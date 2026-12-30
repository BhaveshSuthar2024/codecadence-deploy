// Read-only operator preflight. A receipt never grants runtime authorization.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { pathToFileURL } from "node:url";

const CLEAN_OBSERVATIONS = 3;
const INTERVAL_MS = 1000;
const MAX_RECEIPT_AGE_MS = 30000;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const targetKeys = ["releaseId", "epoch", "sourceDigest", "postgresResourceId"];
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
function failure(code, observations = []) {
  return Object.assign(new Error(code), { code, observations });
}
function identity(name) {
  if (/^cc:[a-f0-9]{24}:(API|RUN_WORKER|SUBMISSION_WORKER)$/.test(name ?? ""))
    return { application: name };
  return { application: "OTHER_REDACTED", nameSha256: hash(String(name)) };
}
export function sanitizeDatabaseClientIdentities(rows, compatibleNames) {
  return rows.map((r) => ({
    ...identity(r.application_name),
    compatible: compatibleNames.includes(r.application_name),
  }));
}

export function assertTransitionReceipt(receipt, expected, now = Date.now()) {
  assert.equal(receipt.version, 1);
  assert.equal(receipt.passed, true);
  assert.equal(receipt.bootstrapAuthorized, false);
  assert.equal(receipt.observerClosed, true);
  for (const key of targetKeys)
    assert.equal(receipt.target[key], expected[key]);
  const clean = receipt.observations.slice(-CLEAN_OBSERVATIONS);
  assert.equal(clean.length, CLEAN_OBSERVATIONS);
  assert.ok(clean.every((r) => r.compatible === true));
  const at = Date.parse(clean.at(-1).at);
  assert.ok(now >= at && now - at <= MAX_RECEIPT_AGE_MS);
  for (let i = 1; i < clean.length; i++)
    assert.ok(
      Date.parse(clean[i].at) - Date.parse(clean[i - 1].at) >= INTERVAL_MS,
    );
  assert.ok(Date.parse(receipt.observerClosedAt) >= at);
  assert.ok(Date.parse(receipt.observerClosedAt) <= now);
  return true;
}

export async function waitForCleanClients({
  target,
  compatibleNames,
  observe,
  close,
  closeOwnedPools = async () => {},
  now = Date.now,
  sleep = delay,
  maxWaitMs = 45000,
}) {
  assert.ok(maxWaitMs > 0 && maxWaitMs <= 45000);
  assert.equal(compatibleNames.length, 3);
  const observations = [];
  let count = 0;
  const started = now(),
    deadline = started + maxWaitMs;
  let clean = false;
  try {
    // Never ignore an operator pool in the predicate. End owned pools first.
    await closeOwnedPools();
    while (now() <= deadline) {
      const rows = await observe();
      const at = now();
      if (at < started || at > deadline)
        throw failure("MODE_TRANSITION_OBSERVATION_EXPIRED", observations);
      const compatible = rows.every((r) =>
        compatibleNames.includes(r.application_name),
      );
      observations.push({
        at: new Date(at).toISOString(),
        compatible,
        clients: sanitizeDatabaseClientIdentities(rows, compatibleNames),
      });
      count = compatible ? count + 1 : 0;
      if (count === CLEAN_OBSERVATIONS) {
        clean = true;
        break;
      }
      // Timers may wake slightly early. Do not weaken the minimum separation.
      while (now() < at + INTERVAL_MS) await sleep(at + INTERVAL_MS - now());
    }
    if (!clean) throw failure("MODE_TRANSITION_CLIENTS_BLOCKED", observations);
  } finally {
    // No observer connection survives into API bootstrap, even on failure.
    await close();
  }
  const receipt = {
    version: 1,
    passed: true,
    bootstrapAuthorized: false,
    target,
    observations,
    observerClosed: true,
    observerClosedAt: new Date(now()).toISOString(),
    deployBefore: new Date(
      Date.parse(observations.at(-1).at) + MAX_RECEIPT_AGE_MS,
    ).toISOString(),
  };
  assertTransitionReceipt(receipt, target, now());
  return receipt;
}

export async function describeClientPolicy(target) {
  const {
    runtimeCompatibleDatabaseConnectionNames,
    RUNTIME_DATABASE_CLIENTS_QUERY,
    runtimeReleaseFiles,
  } = await import("../dist/src/config/runtime-resource.verifier.js");
  const { runtimeDigest } =
    await import("../dist/src/config/runtime-manifest.js");
  assert.equal(runtimeDigest(await runtimeReleaseFiles()), target.sourceDigest);
  assert.ok(target.releaseId && target.epoch);
  return {
    query: RUNTIME_DATABASE_CLIENTS_QUERY,
    compatibleNames: runtimeCompatibleDatabaseConnectionNames({
      releaseId: target.releaseId,
      cutoverEpoch: target.epoch,
    }),
    sourceDigest: target.sourceDigest,
  };
}

export async function observeFromFile(file) {
  const cfg = JSON.parse(await readFile(file, "utf8"));
  assert.equal(cfg.suspensionConfirmed, true);
  const text = (await readFile(cfg.environmentFile, "utf8")).replace(
    /^\uFEFF/,
    "",
  );
  const env = text.trimStart().startsWith("{")
    ? JSON.parse(text)
    : parseEnv(text);
  const manifest = JSON.parse(await readFile(cfg.manifestFile, "utf8"));
  const { loadBootstrapConfiguration } =
    await import("../dist/src/config/runtime-bootstrap.configuration.js");
  const { runtimeDigest } =
    await import("../dist/src/config/runtime-manifest.js");
  const configuration = await loadBootstrapConfiguration("API", env);
  const snapshot = configuration.snapshot;
  assert.equal(snapshot.role, "API");
  assert.equal(env.RUN_CODE_ADMISSION_ENABLED, "false");
  assert.equal(env.SUBMISSION_ADMISSION_ENABLED, "false");
  assert.ok(!snapshot.permissions.some((p) => p.endsWith("_ADMIT")));
  assert.equal(manifest.role, "API");
  assert.equal(manifest.profile, snapshot.profile);
  assert.equal(manifest.releaseId, snapshot.releaseId);
  assert.equal(manifest.cutover.epoch, snapshot.cutoverEpoch);
  assert.equal(manifest.sourceDigest, snapshot.sourceDigest);
  assert.deepEqual(manifest.resources, snapshot.resources);
  assert.equal(env.DB_HOST, cfg.expectedHost);
  assert.equal(env.DB_NAME, cfg.expectedDatabase);
  assert.equal(env.DB_USERNAME, cfg.expectedRole);
  const production = snapshot.profile === "PROTECTED_PRODUCTION";
  if (production) {
    assert.equal(env.DB_TLS_MODE, "VERIFY_FULL");
    assert.match(env.DB_HOST, /^[a-z0-9.-]+\.neon\.tech$/);
    assert.ok(!env.DB_HOST.includes("-pooler."));
  } else {
    assert.equal(snapshot.profile, "PROTECTED_LOCAL");
    assert.equal(cfg.isolatedFixture, "APPROVED_DISPOSABLE_POSTGRES");
    assert.equal(env.NODE_ENV, "development");
    assert.equal(env.DB_HOST, "127.0.0.1");
    assert.match(env.DB_NAME, /^codecadence_local_[a-f0-9]{32}$/);
  }
  const target = {
    releaseId: snapshot.releaseId,
    epoch: snapshot.cutoverEpoch,
    sourceDigest: snapshot.sourceDigest,
    postgresResourceId: snapshot.resources.postgres,
  };
  const policy = await describeClientPolicy(target);
  const pg = (await import("pg")).default;
  const client = new pg.Client({
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    database: env.DB_NAME,
    user: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    application_name: "cc_mode_transition_observer",
    options: "-c default_transaction_read_only=on",
    ssl: production
      ? {
          rejectUnauthorized: true,
          minVersion: "TLSv1.2",
          ...(cfg.caFile ? { ca: await readFile(cfg.caFile, "utf8") } : {}),
        }
      : false,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
  });
  let connected = false;
  const close = () => client.end();
  const observe = async () => {
    if (!connected) {
      await client.connect();
      connected = true;
      if (production) assert.equal(client.connection.stream.authorized, true);
    }
    // Separate read-only transactions avoid pg_stat_activity's cached snapshot.
    await client.query("BEGIN READ ONLY");
    try {
      await client.query("SET LOCAL statement_timeout='5000'");
      const {
        rows: [id],
      } = await client.query(
        "SELECT current_database() AS database,current_user AS role,(SELECT oid::text FROM pg_database WHERE datname=current_database()) AS oid,(SELECT system_identifier::text FROM pg_control_system()) AS system_identifier,inet_server_addr()::text AS address,inet_server_port() AS port,current_setting('transaction_read_only') AS readonly",
      );
      const pin = manifest.verification.postgres;
      assert.equal(id.readonly, "on");
      assert.equal(id.database, env.DB_NAME);
      assert.equal(id.role, env.DB_USERNAME);
      assert.equal(id.oid, pin.databaseOid);
      assert.equal(id.system_identifier, pin.systemIdentifier);
      assert.equal(id.address, pin.serverAddress);
      assert.equal(id.port, pin.serverPort);
      assert.equal(
        runtimeDigest([id.system_identifier, id.oid]),
        target.postgresResourceId,
      );
      return (await client.query(policy.query)).rows;
    } finally {
      await client.query("ROLLBACK");
    }
  };
  return waitForCleanClients({
    target,
    compatibleNames: policy.compatibleNames,
    observe,
    close,
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const [action, file] = process.argv.slice(2);
    if (action === "observe" && file && process.argv.length === 4)
      console.log(JSON.stringify(await observeFromFile(file)));
    else if (action === "policy" && process.argv.length === 3) {
      let body = "";
      for await (const chunk of process.stdin) body += chunk;
      console.log(JSON.stringify(await describeClientPolicy(JSON.parse(body))));
    } else throw failure("MODE_TRANSITION_ARGUMENTS");
  } catch (error) {
    const code =
      typeof error.code === "string" &&
      /^MODE_TRANSITION_[A-Z_]+$/.test(error.code)
        ? error.code
        : "MODE_TRANSITION_REJECTED";
    console.log(
      JSON.stringify({
        version: 1,
        passed: false,
        code,
        observations: error.observations ?? [],
        bootstrapAuthorized: false,
      }),
    );
    process.exitCode = 1;
  }
}
