// Explicit owner-only maintenance. Never called by API/worker startup.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { secretEnvironment } from "./secrets.mjs";

export function assertNeonTarget(env, identity, write = false) {
  assert.equal(env.NODE_ENV, "production");
  assert.equal(env.DB_TLS_MODE, "VERIFY_FULL");
  assert.match(env.DB_HOST ?? "", /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech$/);
  assert.ok(!env.DB_HOST.includes("-pooler."), "Use the direct Neon endpoint.");
  assert.equal(env.DB_HOST, env.NEON_EXPECTED_HOST);
  assert.equal(env.DB_NAME, env.NEON_EXPECTED_DATABASE);
  assert.equal(env.DB_USERNAME, env.NEON_EXPECTED_ROLE);
  assert.equal(identity.database, env.NEON_EXPECTED_DATABASE);
  assert.equal(identity.role, env.NEON_EXPECTED_ROLE);
  assert.ok(identity.version >= 160000 && identity.version < 170000);
  assert.equal(identity.recovery, false);
  assert.match(String(identity.oid), /^[1-9][0-9]*$/);
  if (write) {
    assert.equal(String(identity.oid), env.NEON_EXPECTED_DATABASE_OID);
    assert.equal(
      env.NEON_OPERATION_APPROVAL,
      "APPROVED_FRESH_NEON_INITIALIZATION",
    );
    assert.ok(identity.can_create && identity.can_create_schema);
  }
}

export function validateReceiptPrefix(catalog, rows, assertApplied) {
  assert.ok(rows.length <= catalog.length);
  if (rows.length) assertApplied(catalog.slice(0, rows.length), rows);
  return createHash("sha256")
    .update(
      JSON.stringify(
        rows.map(({ name, timestamp }) => ({
          name,
          timestamp: String(timestamp),
        })),
      ),
    )
    .digest("hex");
}

export async function neonMaintenance(action, suppliedEnv = process.env) {
  assert.ok(["status", "migrate", "seed-catalog"].includes(action));
  const env = await secretEnvironment(suppliedEnv);
  // The source is imported only after explicit production configuration validation.
  assertNeonTarget(env, {
    database: env.DB_NAME,
    role: env.DB_USERNAME,
    version: 160000,
    recovery: false,
    oid: "1",
  });
  assert.equal(env.NODE_TLS_REJECT_UNAUTHORIZED, undefined);
  assert.ok(!env.APPLICATION_ENV_FILE);
  // In the production image this file lives in ops/, alongside maintenance.mjs.
  const { default: source } = await import("../dist/database/data-source.js");
  const { MigrationExecutor } = await import("typeorm");
  const { loadMigrationCatalog, assertAppliedMigrations } =
    await import("../dist/database/migration-registry.js");
  const catalog = (await loadMigrationCatalog()).map((row) => row.name);
  assert.equal(source.options.type, "postgres");
  assert.equal(source.options.host, env.DB_HOST);
  assert.equal(source.options.database, env.DB_NAME);
  assert.equal(source.options.username, env.DB_USERNAME);
  assert.equal(source.options.password, env.DB_PASSWORD);
  assert.equal(source.options.port, Number(env.DB_PORT ?? 5432));
  assert.equal(source.options.installExtensions, false);
  assert.equal(source.options.ssl.rejectUnauthorized, true);
  assert.equal(source.options.synchronize, false);
  let runner;
  try {
    await source.initialize(); // No DDL: installExtensions/synchronize/migrationsRun are false.
    runner = source.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    if (action === "status") await runner.query("SET TRANSACTION READ ONLY");
    await runner.query(
      "SET LOCAL statement_timeout='30000'; SET LOCAL lock_timeout='3000'",
    );
    const [identity] =
      await runner.query(`SELECT current_database() AS database,
      current_user AS role, current_setting('server_version_num')::int AS version,
      pg_is_in_recovery() AS recovery,
      (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS oid,
      has_database_privilege(current_database(),'CREATE') AS can_create,
      has_schema_privilege('public','CREATE') AS can_create_schema`);
    assertNeonTarget(env, identity, action !== "status");
    if (action !== "status")
      await runner.query("SELECT pg_advisory_xact_lock(416021,1)");
    const [receiptTable] = await runner.query(
      "SELECT to_regclass('public.migrations') AS name",
    );
    const rows = receiptTable.name
      ? await runner.query(
          "SELECT name,timestamp FROM public.migrations ORDER BY timestamp,id",
        )
      : [];
    const receiptSha256 = validateReceiptPrefix(
      catalog,
      rows,
      assertAppliedMigrations,
    );
    const extensions = await runner.query(
      "SELECT name FROM pg_available_extensions WHERE name IN ('uuid-ossp','citext','pg_trgm') ORDER BY name",
    );
    assert.deepEqual(
      extensions.map((row) => row.name),
      ["citext", "pg_trgm", "uuid-ossp"],
    );
    if (action !== "status") {
      assert.equal(receiptSha256, env.NEON_EXPECTED_RECEIPT_SHA256);
      const [other] = await runner.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND pid<>pg_backend_pid() AND usename IN (current_user,'cc_app')",
      );
      assert.equal(
        other.n,
        0,
        "Suspend API and close other owner sessions first.",
      );
      if (action === "migrate") {
        // First deployment only. Partial/unrecognized historical upgrades require review.
        assert.ok(rows.length === 0 || rows.length === catalog.length);
        if (!rows.length) {
          const [tables] = await runner.query(
            "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'",
          );
          assert.equal(
            tables.n,
            0,
            "Fresh initialization refuses existing tables.",
          );
        }
        const executor = new MigrationExecutor(source, runner);
        executor.transaction = "all";
        await executor.executePendingMigrations();
      } else {
        assertAppliedMigrations(catalog, rows);
        const { seedCatalog } = await import("./seed.mjs");
        await seedCatalog(
          {
            query: async (sql, params) => ({
              rows: await runner.query(sql, params),
            }),
          },
          false,
        );
      }
    }
    const applied =
      action === "migrate"
        ? await runner.query(
            "SELECT name,timestamp FROM public.migrations ORDER BY timestamp,id",
          )
        : rows;
    const finalHash = validateReceiptPrefix(
      catalog,
      applied,
      assertAppliedMigrations,
    );
    await runner.commitTransaction();
    return {
      identityVerified: true,
      permissions: {
        databaseCreate: identity.can_create,
        schemaCreate: identity.can_create_schema,
      },
      databaseOid: identity.oid,
      receiptSha256: finalHash,
      applied: applied.map((row) => row.name),
      pending: catalog.slice(applied.length),
      requiredExtensionsAvailable: true,
    };
  } finally {
    if (runner?.isTransactionActive) await runner.rollbackTransaction();
    if (runner) await runner.release();
    if (source.isInitialized) await source.destroy();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    assert.equal(process.argv.length, 3);
    console.log(JSON.stringify(await neonMaintenance(process.argv[2])));
  } catch {
    console.error(
      "Neon maintenance rejected or failed. No credentials/error payloads are printed. Check the private target and receipt preflight.",
    );
    process.exitCode = 1;
  }
}
