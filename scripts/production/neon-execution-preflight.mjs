// Read-only permission/identity assessment. Does not grant roles or alter guards.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

export function assessNeonExecution(row) {
  return {
    identityMatched: row.identityMatched === true,
    certificateAuthorized: row.certificateAuthorized === true,
    readOnly: row.readOnly === true,
    migrationRead: row.migrationRead === true,
    receiptReaderVerified: row.receiptReaderVerified === true,
    controlSystemExecute: row.controlSystemExecute === true,
    systemIdentityReadable: row.systemIdentityReadable === true,
    protectedBootstrapReady:
      [
        "identityMatched",
        "certificateAuthorized",
        "readOnly",
        "receiptReaderVerified",
        "controlSystemExecute",
        "systemIdentityReadable",
      ].every((key) => row[key] === true) && row.migrationRead === false,
  };
}

export async function neonExecutionPreflight({
  runtimeFile,
  ownerPinFile,
  caFile,
  expectedOid,
  expectedReceiptDefinitionSha256,
  pg,
}) {
  const env = parseEnv(await readFile(runtimeFile, "utf8"));
  const pin = parseEnv(await readFile(ownerPinFile, "utf8"));
  const owner = new URL(pin.NEON_OWNER_CONNECTION_STRING);
  assert.equal(env.DB_TLS_MODE, "VERIFY_FULL");
  assert.equal(env.DB_HOST, owner.hostname);
  assert.equal(env.DB_NAME, decodeURIComponent(owner.pathname.slice(1)));
  assert.match(env.DB_HOST, /^[a-z0-9.-]+\.neon\.tech$/);
  assert.ok(!env.DB_HOST.includes("-pooler."));
  assert.match(String(expectedOid), /^[1-9][0-9]*$/);
  const client = new pg.Client({
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    database: env.DB_NAME,
    user: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    ssl: {
      ca: await readFile(caFile, "utf8"),
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
    },
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
    application_name: "codecadence_readonly_execution_preflight",
  });
  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout='5000'");
    const {
      rows: [row],
    } =
      await client.query(`SELECT current_database() AS database,current_user AS role,
      current_setting('server_version_num')::int AS version,
      current_setting('transaction_read_only') AS read_only,
      (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS oid,
      has_table_privilege(current_user,'public.migrations','SELECT') AS migration_read,
      has_function_privilege(current_user,'pg_catalog.pg_control_system()','EXECUTE') AS control_execute`);
    const identityMatched =
      row.database === env.DB_NAME &&
      row.role === env.DB_USERNAME &&
      row.oid === String(expectedOid) &&
      row.version >= 160000 &&
      row.version < 170000;
    assert.ok(identityMatched, "Neon identity mismatch");
    let systemIdentityReadable = false;
    let receiptReaderVerified = false;
    if (/^[a-f0-9]{64}$/.test(expectedReceiptDefinitionSha256 ?? "")) {
      const {
        rows: [reader],
      } = await client.query(
        "SELECT pg_get_functiondef(p.oid) AS definition,r.rolname AS owner,p.prosecdef AS definer,r.rolcanlogin AS login FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='cc_verification' AND p.proname='migration_receipts' AND p.pronargs=0 AND has_function_privilege(current_user,p.oid,'EXECUTE')",
      );
      receiptReaderVerified = Boolean(
        reader &&
        reader.owner === "cc_receipt_owner" &&
        reader.definer &&
        !reader.login &&
        createHash("sha256").update(reader.definition).digest("hex") ===
          expectedReceiptDefinitionSha256,
      );
    }
    if (row.control_execute) {
      const {
        rows: [system],
      } = await client.query(
        "SELECT system_identifier::text FROM pg_control_system()",
      );
      systemIdentityReadable = /^[0-9]+$/.test(system.system_identifier);
    }
    const result = assessNeonExecution({
      identityMatched,
      certificateAuthorized: client.connection.stream.authorized === true,
      readOnly: row.read_only === "on",
      migrationRead: row.migration_read,
      receiptReaderVerified,
      controlSystemExecute: row.control_execute,
      systemIdentityReadable,
    });
    await client.query("ROLLBACK");
    return result;
  } finally {
    await client.end().catch(() => undefined);
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const [
      runtimeFile,
      ownerPinFile,
      caFile,
      expectedOid,
      expectedReceiptDefinitionSha256,
    ] = process.argv.slice(2);
    assert.ok(process.argv.length === 6 || process.argv.length === 7);
    const require = createRequire(resolve("apps/api/package.json"));
    const result = await neonExecutionPreflight({
      runtimeFile,
      ownerPinFile,
      caFile,
      expectedOid,
      expectedReceiptDefinitionSha256,
      pg: require("pg"),
    });
    console.log(JSON.stringify(result));
    if (!result.protectedBootstrapReady) process.exitCode = 2;
  } catch {
    console.error("NEON_EXECUTION_PREFLIGHT_FAILED; details withheld.");
    process.exitCode = 1;
  }
}
