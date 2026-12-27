// Explicit administrative jobs only; never run by API/worker startup.
import assert from "node:assert/strict";
import pg from "pg";
import { secretEnvironment } from "./secrets.mjs";
import { readFile } from "node:fs/promises";

let client, source;
try {
  const env = await secretEnvironment(process.env);
  const action = process.argv[2];
  assert.ok(
    ["status", "migrate", "grant-runtime", "seed-catalog"].includes(action),
  );
  assert.equal(env.NODE_ENV, "production");
  assert.equal(env.DB_HOST, "postgres");
  assert.equal(env.DB_PORT, "5432");
  assert.equal(env.DB_NAME, "codecadence");
  assert.equal(env.DB_USERNAME, "cc_owner");
  assert.match(
    env.EXPECTED_POSTGRES_SYSTEM_IDENTIFIER ?? "",
    /^[1-9][0-9]{9,24}$/,
  );
  client = new pg.Client({
    host: env.DB_HOST,
    port: 5432,
    database: env.DB_NAME,
    user: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    connectionTimeoutMillis: 5000,
    application_name: "cc-production-maintenance",
    statement_timeout: 30000,
  });
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const {
    rows: [id],
  } =
    await client.query(`SELECT current_database() AS database,current_user AS role,
    inet_server_port() AS port,current_setting('server_version_num')::int AS version,
    (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier`);
  assert.equal(id.database, env.DB_NAME);
  assert.equal(id.role, env.DB_USERNAME);
  assert.equal(id.port, 5432);
  assert.ok(id.version >= 160000 && id.version < 170000);
  assert.equal(id.system_identifier, env.EXPECTED_POSTGRES_SYSTEM_IDENTIFIER);
  await client.query("COMMIT");
  const { loadMigrationCatalog, assertAppliedMigrations } =
    await import("../dist/database/migration-registry.js");
  const catalog = (await loadMigrationCatalog()).map((row) => row.name);
  const exists = (
    await client.query("SELECT to_regclass('public.migrations') AS name")
  ).rows[0].name;
  const applied = exists
    ? (
        await client.query(
          "SELECT name,timestamp FROM public.migrations ORDER BY timestamp,id",
        )
      ).rows
    : [];
  const names = applied.map((row) => row.name);
  assert.equal(new Set(names).size, names.length);
  // An applied set must be the exact ordered registry prefix; never invent receipts.
  assert.deepEqual(names, catalog.slice(0, names.length));
  assertAppliedMigrations(catalog.slice(0, names.length), applied);
  if (action === "status") {
    console.log(
      JSON.stringify({
        identityVerified: true,
        applied: names,
        pending: catalog.slice(names.length),
      }),
    );
  } else {
    assert.equal(
      env.DATABASE_OPERATION_APPROVAL,
      "APPROVED_FRESH_CODECADENCE_DATABASE",
    );
    const {
      rows: [other],
    } = await client.query(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND pid<>pg_backend_pid()",
    );
    assert.equal(
      other.n,
      0,
      "Stop all application/database clients before maintenance.",
    );
    if (action === "migrate") {
      await client.end();
      client = undefined;
      // Explicitly suppress TypeORM's implicit extension installation.
      source = (await import("../dist/database/data-source.js")).default;
      source.setOptions({ installExtensions: false, logging: false });
      await source.initialize();
      const result = await source.runMigrations({ transaction: "all" });
      console.log(JSON.stringify({ migrated: result.map((row) => row.name) }));
    } else {
      assertAppliedMigrations(catalog, applied);
      if (action === "grant-runtime") {
        const password = String(
          await readFile("/run/secrets/app_pg_password", "utf8"),
        ).trim();
        assert.match(password, /^[a-f0-9]{64}$/);
        await client.query("BEGIN");
        // Do not allow credential-bearing DDL to appear in PostgreSQL error logs.
        await client.query("SET LOCAL log_min_error_statement=panic");
        const roles = (
          await client.query(
            "SELECT rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls FROM pg_roles WHERE rolname='cc_app'",
          )
        ).rows;
        if (!roles.length)
          await client.query(
            "CREATE ROLE cc_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '" +
              password +
              "'",
          );
        else
          assert.ok(
            Object.values(roles[0]).every((value) => value === false),
            "Unexpected application role privilege.",
          );
        await client.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC;
          GRANT CONNECT ON DATABASE codecadence TO cc_app;
          GRANT USAGE ON SCHEMA public TO cc_app;
          GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO cc_app;
          GRANT USAGE,SELECT,UPDATE ON ALL SEQUENCES IN SCHEMA public TO cc_app;
          REVOKE INSERT,UPDATE,DELETE ON public.migrations FROM cc_app;
          ALTER DEFAULT PRIVILEGES FOR ROLE cc_owner IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO cc_app;
          ALTER DEFAULT PRIVILEGES FOR ROLE cc_owner IN SCHEMA public GRANT USAGE,SELECT,UPDATE ON SEQUENCES TO cc_app`);
        await client.query("COMMIT");
        console.log(
          "Runtime grants applied; no existing password was changed.",
        );
      } else {
        const { seedCatalog } = await import("./seed.mjs");
        await seedCatalog(client);
        console.log(
          "Fresh minimal catalog created with zero fabricated statistics.",
        );
      }
    }
  }
} catch {
  if (client) await client.query("ROLLBACK").catch(() => undefined);
  console.error(
    "Maintenance rejected or failed; verify identity, approval and prior state privately.",
  );
  process.exitCode = 1;
} finally {
  if (client) await client.end();
  if (source?.isInitialized) await source.destroy();
}
