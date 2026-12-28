// Explicit disposable Docker-only test; no AWS, hosted credentials or host ports.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { managedTlsFixture } from "../../apps/api/test/managed-tls-fixture.ts";
assert.equal(
  process.env.PROVIDER_TRANSPORT_TEST_APPROVAL,
  "APPROVED_DISPOSABLE_LOCAL",
);
for (const key of [
  "DOCKER_HOST",
  "DOCKER_CONTEXT",
  "DOCKER_TLS_VERIFY",
  "DOCKER_CERT_PATH",
])
  assert.ok(!process.env[key]);
const image = process.argv[2];
assert.match(
  image ?? "",
  /^codecadence-(?:worker|api):transport-[a-f0-9]{16}$/,
);
const id = randomUUID().replaceAll("-", ""),
  directory = path.resolve(".dev-runtime/provider-transport-" + id),
  label = "codecadence.provider-transport=" + id;
const containers = [];
let volumeCreated = false,
  volumeRemoved = false,
  containersRemoved = 0,
  fixture,
  other;
const docker = (args) => {
  const r = spawnSync("docker.exe", ["--context", "desktop-linux", ...args], {
    encoding: "utf8",
    timeout: 120000,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.error || r.status !== 0)
    throw Error("Local Docker check failed: " + args.slice(0, 2).join(" "));
  return r.stdout.trim();
};
const volume = "codecadence-provider-transport-" + id;
const inspect = (cid) => {
  const r = JSON.parse(docker(["inspect", cid]))[0];
  assert.equal(r.Id, cid);
  assert.equal(r.Config.Labels["codecadence.provider-transport"], id);
  assert.equal(r.HostConfig.NetworkMode, "none");
  assert.equal(Object.keys(r.HostConfig.PortBindings ?? {}).length, 0);
  return r;
};
const create = (args) => {
  const cid = docker([
    "create",
    "--label",
    label,
    "--network",
    "none",
    ...args,
  ]);
  assert.match(cid, /^[a-f0-9]{64}$/);
  containers.push(cid);
  inspect(cid);
  return cid;
};
try {
  assert.equal(
    JSON.parse(docker(["context", "inspect", "desktop-linux"]))[0].Endpoints
      .docker.Host,
    "npipe:////./pipe/dockerDesktopLinuxEngine",
  );
  fs.mkdirSync(directory);
  fixture = managedTlsFixture();
  other = managedTlsFixture();
  const f = { ca: String(fixture.ca), otherCa: String(other.ca) };
  for (const name of [
    "server",
    "ipServer",
    "client",
    "otherClient",
    "expired",
    "expiredClient",
  ])
    f[name] = Object.fromEntries(
      Object.entries(fixture[name]).map(([k, v]) => [k, String(v)]),
    );
  fs.writeFileSync(path.join(directory, "fixtures.json"), JSON.stringify(f));
  fs.copyFileSync(
    "apps/api/test/provider-relay-linux.mjs",
    path.join(directory, "test.mjs"),
  );
  docker(["volume", "create", "--label", label, volume]);
  volumeCreated = true;
  const prep =
    "const fs=require('node:fs');const f=JSON.parse(fs.readFileSync('/fixture/fixtures.json'));const files={'fixtures.json':JSON.stringify(f),'provider_server_key':f.ipServer.key,'provider_server_cert':f.ipServer.cert,'provider_client_ca':f.ca,'provider_client_key':f.client.key,'provider_client_cert':f.client.cert,'provider_server_ca':f.ca,'other_client_key':f.otherClient.key,'expired_client_cert':f.expiredClient.cert,'expired_client_key':f.expiredClient.key};for(const[n,v]of Object.entries(files)){fs.writeFileSync('/out/'+n,v,{mode:n==='provider_client_key'?0o444:0o600});fs.chownSync('/out/'+n,1000,1000);}fs.chownSync('/out',1000,1000);fs.chmodSync('/out',0o700);";
  const helper = create([
    "--user",
    "0:0",
    "--mount",
    "type=bind,src=" + directory + ",dst=/fixture,readonly",
    "--mount",
    "type=volume,src=" + volume + ",dst=/out",
    "--entrypoint",
    "node",
    image,
    "-e",
    prep,
  ]);
  docker(["start", helper]);
  assert.equal(docker(["wait", helper]), "0");
  for (const name of ["provider-relay.mjs", "managed.mjs"]) {
    docker([
      "cp",
      helper + ":/opt/codecadence/apps/api/ops/" + name,
      path.join(directory, name),
    ]);
    assert.equal(
      createHash("sha256")
        .update(fs.readFileSync(path.join(directory, name)))
        .digest("hex"),
      createHash("sha256")
        .update(fs.readFileSync("scripts/production/" + name))
        .digest("hex"),
      "Packaged transport differs from reviewed source",
    );
  }
  const artifact = JSON.parse(docker(["image", "inspect", image]))[0];
  assert.equal(artifact.Os, "linux");
  assert.equal(artifact.Architecture, "amd64");
  assert.equal(artifact.Config.User, "1000:1000");
  assert.deepEqual(artifact.Config.Entrypoint, [
    "node",
    image.startsWith("codecadence-api:")
      ? "ops/managed.mjs"
      : "ops/entrypoint.mjs",
  ]);
  const runner = create([
    "--user",
    "1000:1000",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,size=16m",
    "--mount",
    "type=bind,src=" + directory + ",dst=/work,readonly",
    "--mount",
    "type=volume,src=" + volume + ",dst=/etc/secrets,readonly",
    "--mount",
    "type=volume,src=" + volume + ",dst=/run/secrets,readonly",
    "--entrypoint",
    "node",
    image,
    "--test",
    "--test-reporter=tap",
    "/work/test.mjs",
  ]);
  docker(["start", runner]);
  const code = docker(["wait", runner]),
    logs = docker(["logs", runner]);
  fs.writeFileSync(path.join(directory, "results.log"), logs);
  console.log(logs);
  assert.equal(code, "0", "Transport tests failed");
  assert.match(logs, /# pass 7/);
  assert.match(logs, /# fail 0/);
  assert.match(logs, /# skipped 0/);
  fs.writeFileSync(
    path.join(directory, "summary.json"),
    JSON.stringify(
      {
        passed: true,
        image,
        packagedModulesVerified: true,
        fixtureProvider: true,
        applicationChild: "TEST_DOUBLE_NOT_NEST",
        awsContacted: false,
        hostPorts: 0,
        operationalCredentialsUsed: false,
        testCount: 7,
      },
      null,
      2,
    ),
  );
  console.log("LOCAL_TRANSPORT_EVIDENCE=" + directory);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  for (const cid of containers) {
    try {
      inspect(cid);
      docker(["rm", "--force", cid]);
      containersRemoved++;
    } catch {
      process.exitCode = 1;
    }
  }
  if (volumeCreated) {
    try {
      const r = JSON.parse(docker(["volume", "inspect", volume]))[0];
      assert.equal(r.Labels["codecadence.provider-transport"], id);
      docker(["volume", "rm", volume]);
      volumeRemoved = true;
    } catch {
      process.exitCode = 1;
    }
  }
  fixture?.clean();
  other?.clean();
  for (const file of ["fixtures.json"])
    if (fs.existsSync(path.join(directory, file)))
      fs.unlinkSync(path.join(directory, file));
  fs.writeFileSync(
    path.join(directory, "cleanup.json"),
    JSON.stringify({
      containers: containers.length,
      containersRemoved,
      volumeRemoved,
      fixtureCredentialsRemoved: !fs.existsSync(
        path.join(directory, "fixtures.json"),
      ),
    }),
  );
}
