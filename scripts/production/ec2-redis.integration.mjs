// Explicit local Docker Desktop test. No application env, AWS, hosted endpoints,
// published ports or production data. Evidence contains assertions, not secrets.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { resolve, join, sep } from "node:path";

const REDIS_IMAGE =
  "redis:7.2.17@sha256:6a8e28edea75d4d5e9c98447447cc6c69f5ddb451f79177b10d76e877a6bdee5";
const root = resolve(".dev-runtime"),
  id = randomUUID().replaceAll("-", ""),
  directory = join(root, "ec2-redis-" + id),
  label = "codecadence.ec2-redis=" + id;
const containers = [],
  volumes = [],
  assertions = [],
  recoveryEvidence = [];
let network,
  failureStage = "initialization",
  failureCode;
const docker = (...args) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    timeout: 120000,
  }).trim();
const inspect = (kind, resource) =>
  JSON.parse(docker(kind, "inspect", resource))[0];
const owned = (resource) => {
  assert.match(resource, /^[a-f0-9]{64}$/);
  const row = JSON.parse(docker("inspect", resource))[0];
  assert.equal(row.Id, resource);
  assert.equal(row.Config.Labels["codecadence.ec2-redis"], id);
  assert.ok(
    !row.HostConfig.PublishAllPorts &&
      Object.keys(row.HostConfig.PortBindings ?? {}).length === 0,
  );
  return row;
};
const run = (...args) => {
  const cid = docker("create", "--label", label, ...args);
  containers.push(cid);
  owned(cid);
  docker("start", cid);
  return cid;
};
const finished = (cid) => {
  const code = docker("wait", cid);
  assert.equal(code, "0");
};
const check = (name) => assertions.push({ name, passed: true });
const helper = (source, target) => {
  const args = [
    "--network",
    "none",
    "--tmpfs",
    "/data:rw",
    "--mount",
    `type=volume,source=${target},target=/target`,
  ];
  if (source)
    args.push(
      "--mount",
      `type=volume,source=${source},target=/source,readonly`,
    );
  const cid = run(
    ...args,
    REDIS_IMAGE,
    "sh",
    "-c",
    source
      ? "cp -a /source/. /target/ && chown -R 999:999 /target"
      : "chown 999:999 /target",
  );
  finished(cid);
};
const redis = (volume) =>
  run(
    "--network",
    network,
    "--user",
    "999:999",
    "--mount",
    `type=volume,source=${volume},target=/data`,
    "--mount",
    `type=bind,source=${directory},target=/run/secrets,readonly`,
    REDIS_IMAGE,
    "sh",
    "/run/secrets/entrypoint.sh",
  );
// Authentication is read inside the container; passwords never enter argv.
const cli = (cid, user, args = []) => {
  owned(cid);
  const file = {
    cc_runtime: "redis_runtime_password",
    cc_verifier: "redis_verifier_password",
    cc_operator: "redis_operator_password",
  }[user];
  assert.ok(file);
  const script = `export REDISCLI_AUTH="$(cat /run/secrets/${file})"; exec redis-cli --tls --cacert /run/secrets/redis_ca --sni localhost -h 127.0.0.1 --user ${user} --raw "$@"`;
  const result = docker("exec", cid, "sh", "-c", script, "redis-test", ...args);
  if (/^(?:ERR|NOAUTH|NOPERM|WRONGPASS|MISCONF|READONLY)\b/m.test(result))
    throw Error("REDIS_COMMAND_REJECTED");
  return result;
};
const ready = async (cid) => {
  for (let i = 0; i < 40; i++) {
    try {
      assert.equal(cli(cid, "cc_operator", ["PING"]), "PONG");
      return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw Error("REDIS_READINESS_FAILED");
};

try {
  assert.equal(
    process.env.EC2_REDIS_TEST_APPROVAL,
    "APPROVED_DISPOSABLE_LOCAL",
  );
  for (const key of [
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH",
  ])
    assert.ok(!process.env[key]);
  const context = JSON.parse(docker("context", "inspect", "desktop-linux"))[0];
  assert.equal(
    context.Endpoints.docker.Host,
    "npipe:////./pipe/dockerDesktopLinuxEngine",
  );
  const engine = JSON.parse(docker("info", "--format", "{{json .}}"));
  assert.equal(engine.OSType, "linux");
  assert.equal(engine.Name, "docker-desktop");
  assert.match(engine.OperatingSystem, /Docker Desktop/);
  mkdirSync(directory, { recursive: false });
  for (const key of [
    "redis_runtime_password",
    "redis_verifier_password",
    "redis_operator_password",
    "redis_marker",
  ])
    writeFileSync(join(directory, key), randomBytes(32).toString("hex"), {
      mode: 0o600,
    });
  writeFileSync(
    join(directory, "entrypoint.sh"),
    readFileSync(
      "infrastructure/managed/ec2-execution/redis-tls-entrypoint.sh",
      "utf8",
    ).replaceAll("\r\n", "\n"),
  );
  const ssl = "C:/Program Files/Git/usr/bin/openssl.exe";
  const openssl = (args) =>
    execFileSync(ssl, args, {
      cwd: directory,
      stdio: "pipe",
      windowsHide: true,
    });
  openssl([
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "ca.key",
    "-out",
    "redis_ca",
    "-days",
    "1",
    "-subj",
    "/CN=CodeCadenceDisposableCA",
  ]);
  openssl([
    "req",
    "-new",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "redis_server_key",
    "-out",
    "server.csr",
    "-subj",
    "/CN=localhost",
  ]);
  writeFileSync(
    join(directory, "server.ext"),
    "subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n",
  );
  openssl([
    "x509",
    "-req",
    "-in",
    "server.csr",
    "-CA",
    "redis_ca",
    "-CAkey",
    "ca.key",
    "-CAcreateserial",
    "-out",
    "redis_server_cert",
    "-days",
    "1",
    "-extfile",
    "server.ext",
  ]);
  network = docker(
    "network",
    "create",
    "--internal",
    "--label",
    label,
    "cc-ec2-redis-" + id,
  );
  const net = inspect("network", network);
  assert.equal(net.Id, network);
  assert.equal(net.Internal, true);
  assert.equal(net.Labels["codecadence.ec2-redis"], id);
  for (const suffix of ["original", "restored"]) {
    const volume = docker(
      "volume",
      "create",
      "--label",
      label,
      "cc-ec2-redis-" + id + "-" + suffix,
    );
    volumes.push(volume);
    assert.equal(inspect("volume", volume).Labels["codecadence.ec2-redis"], id);
    helper(null, volume);
  }
  const cid = redis(volumes[0]);
  await ready(cid);
  assert.match(
    cli(cid, "cc_operator", ["INFO", "server"]),
    /^redis_version:7\.2\.17\r?$/m,
  );
  assert.equal(cli(cid, "cc_operator", ["DBSIZE"]), "0");
  assert.equal(
    cli(cid, "cc_operator", ["CONFIG", "GET", "maxmemory-policy"]),
    "maxmemory-policy\nnoeviction",
  );
  assert.equal(
    cli(cid, "cc_operator", ["CONFIG", "GET", "appendfsync"]),
    "appendfsync\nalways",
  );
  assert.equal(cli(cid, "cc_operator", ["CONFIG", "GET", "port"]), "port\n0");
  const anonymous = docker(
    "exec",
    cid,
    "redis-cli",
    "--tls",
    "--cacert",
    "/run/secrets/redis_ca",
    "--sni",
    "localhost",
    "PING",
  );
  assert.match(anonymous, /NOAUTH/);
  const defaultAuth = docker(
    "exec",
    cid,
    "sh",
    "-c",
    'export REDISCLI_AUTH="$(cat /run/secrets/redis_runtime_password)"; exec redis-cli --tls --cacert /run/secrets/redis_ca --sni localhost --user default PING',
  );
  assert.match(defaultAuth, /WRONGPASS|NOAUTH/);
  check(
    "owned empty pinned Redis 7.2.17; TLS only; noeviction; appendfsync always",
  );
  const marker = readFileSync(join(directory, "redis_marker"), "utf8");
  assert.equal(
    cli(cid, "cc_operator", [
      "SET",
      "codecadence:runtime:resource-identity",
      marker,
      "NX",
    ]),
    "OK",
  );
  assert.equal(
    cli(cid, "cc_verifier", ["GET", "codecadence:runtime:resource-identity"]),
    marker,
  );
  assert.equal(cli(cid, "cc_runtime", ["ACL", "WHOAMI"]), "cc_runtime");
  for (const args of [
    ["SET", "codecadence:runtime:resource-identity", "tamper"],
    ["CONFIG", "GET", "*"],
    ["FLUSHALL"],
  ])
    assert.throws(() => cli(cid, "cc_runtime", args));
  assert.throws(() =>
    cli(cid, "cc_verifier", ["SET", "rate-limit:forbidden", "value"]),
  );
  check(
    "runtime/verifier ACL identities and forbidden administrative/marker mutations",
  );
  writeFileSync(
    join(directory, "client.mjs"),
    String.raw`
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire('/opt/codecadence/apps/api/package.json');const Redis=require('ioredis');const {Queue,Worker,QueueEvents}=require('bullmq');
assert.equal(require('bullmq/package.json').version,'5.81.5');assert.equal(require('ioredis/package.json').version,'5.11.1');
const options={host:'127.0.0.1',port:6379,username:'cc_runtime',password:readFileSync('/run/secrets/redis_runtime_password','utf8'),tls:{ca:readFileSync('/run/secrets/redis_ca'),servername:'localhost',rejectUnauthorized:true,minVersion:'TLSv1.2'},maxRetriesPerRequest:null};
const clients=[];const make=()=>{const r=new Redis(options);clients.push(r);return r;};const client=make(),blocking=make();
const queue=new Queue('code-executions',{connection:make()}),events=new QueueEvents('code-executions',{connection:make()});
const worker=new Worker('code-executions',async job=>({ok:job.data.ok}),{connection:make(),concurrency:1});
try{await Promise.all([queue.waitUntilReady(),worker.waitUntilReady(),events.waitUntilReady()]);
 assert.equal(await client.eval("return redis.call('SET',KEYS[1],ARGV[1])",1,'rate-limit:recovery-evidence','retained'),'OK');
 const job=await queue.add('offline-fixture',{ok:true},{jobId:'disposable-test',removeOnComplete:false});assert.deepEqual(await job.waitUntilFinished(events,10000),{ok:true});
 const pending=blocking.bzpopmin('rate-limit:blocking',0.5);await client.zadd('rate-limit:blocking',1,'bounded');assert.equal((await pending)[1],'bounded');
 const streams=blocking.xread('BLOCK',1000,'STREAMS','rate-limit:stream','$');await new Promise(r=>setTimeout(r,50));await client.xadd('rate-limit:stream','*','field','bounded');assert.ok(await streams);
 assert.equal(await client.get('rate-limit:recovery-evidence'),'retained');
}finally{await worker.close();await events.close();await queue.close();for(const c of clients)c.disconnect();}
console.log('BULLMQ_LUA_BLOCKING_TLS_PASSED');
`,
  );
  const runner = run(
    "--network",
    "container:" + cid,
    "--mount",
    `type=bind,source=${directory},target=/run/secrets,readonly`,
    "--entrypoint",
    "node",
    "codecadence-dependency-review-api:verified",
    "/run/secrets/client.mjs",
  );
  finished(runner);
  assert.equal(docker("logs", runner), "BULLMQ_LUA_BLOCKING_TLS_PASSED");
  check(
    "BullMQ retained job; atomic Lua; independent blocking BZPOPMIN and XREAD over trusted TLS",
  );
  failureStage = "original retained BullMQ completion";
  assert.ok(
    cli(cid, "cc_runtime", [
      "ZSCORE",
      "bull:code-executions:completed",
      "disposable-test",
    ]).length > 0,
  );
  const observe = (container, stage) =>
    recoveryEvidence.push({
      stage,
      keys: Number(cli(container, "cc_operator", ["DBSIZE"])),
      completedType: cli(container, "cc_operator", [
        "TYPE",
        "bull:code-executions:completed",
      ]),
      jobExists: cli(container, "cc_operator", [
        "EXISTS",
        "bull:code-executions:disposable-test",
      ]),
      completedTtl: cli(container, "cc_operator", [
        "TTL",
        "bull:code-executions:completed",
      ]),
    });
  observe(cid, "before-backup");
  docker("stop", "--time", "30", cid);
  assert.equal(owned(cid).State.Running, false);
  docker("cp", cid + ":/data/appendonlydir", join(directory, "aof-evidence"));
  const files = readdirSync(join(directory, "aof-evidence"));
  recoveryEvidence.push({
    stage: "cold-aof",
    files: files.map((name) => {
      const bytes = readFileSync(join(directory, "aof-evidence", name));
      return {
        name,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
    }),
  });
  // Cold copy only after graceful stop: whole multipart AOF directory/manifest.
  helper(volumes[0], volumes[1]);
  docker("start", cid);
  await ready(cid);
  const scrub = (text) =>
    [
      "redis_runtime_password",
      "redis_verifier_password",
      "redis_operator_password",
      "redis_marker",
    ].reduce(
      (s, key) =>
        s.replaceAll(readFileSync(join(directory, key), "utf8"), "[REDACTED]"),
      text,
    );
  recoveryEvidence.push({
    stage: "aof-load-diagnostics",
    lines: scrub(docker("logs", cid))
      .split("\n")
      .filter((line) => /ACL|EXEC|AOF|error/i.test(line)),
  });
  assert.ok(
    !docker("logs", cid).includes("CRITICAL"),
    "Redis must not report discarded AOF transactions",
  );
  observe(cid, "same-volume-restart");
  assert.equal(
    cli(cid, "cc_runtime", ["GET", "rate-limit:recovery-evidence"]),
    "retained",
  );
  assert.equal(
    cli(cid, "cc_verifier", ["GET", "codecadence:runtime:resource-identity"]),
    marker,
  );
  assert.ok(
    cli(cid, "cc_runtime", [
      "ZSCORE",
      "bull:code-executions:completed",
      "disposable-test",
    ]).length > 0,
  );
  check("same-volume graceful restart retains AOF data and identity marker");
  failureStage = "restored Redis readiness";
  const restored = redis(volumes[1]);
  await ready(restored);
  observe(restored, "restored-volume");
  failureStage = "restored quota key";
  assert.equal(
    cli(restored, "cc_runtime", ["GET", "rate-limit:recovery-evidence"]),
    "retained",
  );
  failureStage = "restored identity marker";
  assert.equal(
    cli(restored, "cc_verifier", [
      "GET",
      "codecadence:runtime:resource-identity",
    ]),
    marker,
  );
  failureStage = "restored retained BullMQ completion";
  assert.equal(
    cli(restored, "cc_runtime", [
      "ZSCORE",
      "bull:code-executions:completed",
      "disposable-test",
    ]).length > 0,
    true,
  );
  check(
    "independent-volume cold AOF backup restores data, marker and retained BullMQ completion",
  );
} catch (error) {
  failureCode =
    error?.code === "ERR_ASSERTION"
      ? "ASSERTION_FAILED"
      : error?.message === "REDIS_COMMAND_REJECTED"
        ? "REDIS_COMMAND_REJECTED"
        : "OPERATION_FAILED";
  process.exitCode = 1;
} finally {
  const cleanupErrors = [];
  for (const cid of containers.reverse())
    try {
      owned(cid);
      docker("rm", "--force", "--volumes", cid);
    } catch {
      cleanupErrors.push("owned container cleanup failed");
    }
  for (const volume of volumes)
    try {
      assert.equal(
        inspect("volume", volume).Labels["codecadence.ec2-redis"],
        id,
      );
      docker("volume", "rm", volume);
    } catch {
      cleanupErrors.push("owned volume cleanup failed");
    }
  if (network)
    try {
      const n = inspect("network", network);
      assert.equal(n.Labels["codecadence.ec2-redis"], id);
      assert.equal(Object.keys(n.Containers ?? {}).length, 0);
      docker("network", "rm", network);
    } catch {
      cleanupErrors.push("owned network cleanup failed");
    }
  assert.ok(
    directory.startsWith(root + sep) &&
      directory === join(root, "ec2-redis-" + id),
  );
  rmSync(directory, { recursive: true, force: true });
  if (cleanupErrors.length) process.exitCode = 1;
  const result = {
    success: !process.exitCode,
    ...(process.exitCode ? { failureStage, failureCode } : {}),
    assertions,
    recoveryEvidence,
    cleanupErrors,
    scope: "LOCAL_DISPOSABLE_DOCKER_NOT_AWS",
    completedAt: new Date().toISOString(),
  };
  mkdirSync(join(root, "execution-host"), { recursive: true });
  writeFileSync(
    join(root, "execution-host", "redis-recovery.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
}
