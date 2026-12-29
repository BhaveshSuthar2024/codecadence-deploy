// Prepare private configuration only. Never reads ambient application env or connects.
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { resolve, dirname, sep } from "node:path";
import { parseEnv } from "node:util";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  managedConfigurationSets,
  runtimeIdentityKeys,
  executionFlags,
} from "./managed-preflight.mjs";

const read = async (file) => {
  const b = await readFile(file),
    s = b
      .toString(b[0] === 255 && b[1] === 254 ? "utf16le" : "utf8")
      .replace(/^\uFEFF/, "");
  return s.trimStart().startsWith("{") ? JSON.parse(s) : parseEnv(s);
};
const envText = (object) =>
  Object.entries(object)
    .map(([key, value]) => key + "=" + JSON.stringify(String(value)))
    .join("\n") + "\n";
export async function prepareManagedRollout({
  baseFile,
  overlayFile,
  artifactFile,
  directory,
}) {
  directory = resolve(directory);
  const parent = dirname(resolve(overlayFile));
  if (
    !/[\\/]\.codecadence-private[\\/]/.test(directory) ||
    !directory.startsWith(parent + sep)
  )
    throw Error("PRIVATE_OUTPUT_REQUIRED");
  try {
    await access(directory);
    throw Error("OUTPUT_EXISTS");
  } catch (e) {
    if (e.code !== "ENOENT") throw Error("NEW_PRIVATE_OUTPUT_REQUIRED");
  }
  const base = await read(baseFile),
    overlay = await read(overlayFile),
    artifact = await read(artifactFile);
  if (
    !/^[a-f0-9]{64}$/.test(artifact.sourceDigest) ||
    !Array.isArray(artifact.files) ||
    !Array.isArray(artifact.migrations)
  )
    throw Error("ARTIFACT_REQUIRED");
  const releaseId = "managed-candidate-" + artifact.sourceDigest.slice(0, 16),
    epoch = randomUUID(),
    notBefore = new Date().toISOString().slice(0, 10) + "T00:00:00.000Z";
  const oldControl = await read(
    resolve(parent, "distributed-control.private.json"),
  );
  const roles = [
    ["API", "runtime-api"],
    ["RUN_WORKER", "run-worker"],
    ["SUBMISSION_WORKER", "submit-worker"],
  ];
  const manifests = {},
    configs = {},
    peers = [];
  for (const [role, name] of roles) {
    const prior = await read(resolve(parent, "manifests", name + ".json"));
    const launchId = randomUUID();
    const common = {
      ...overlay,
      RUNTIME_PROFILE: "PROTECTED_PRODUCTION",
      RUNTIME_RELEASE_ID: releaseId,
      RUNTIME_LAUNCH_ID: launchId,
      RUNTIME_SOURCE_DIGEST: artifact.sourceDigest,
      RUNTIME_CUTOVER_EPOCH: epoch,
      RUNTIME_CUTOVER_AT: notBefore,
      RUNTIME_MANIFEST_PATH:
        role === "API"
          ? "/etc/secrets/runtime-api.json"
          : "/run/codecadence-runtime/" + name + ".json",
    };
    let config;
    if (role === "API")
      config = managedConfigurationSets(base, common).protected;
    else {
      config = { ...(await read(resolve(parent, "host", name + ".env"))) };
      for (const key of [...runtimeIdentityKeys, "JUDGE0_URL"])
        config[key] = common[key];
      for (const key of executionFlags) config[key] = "false";
      config.RUNTIME_PROFILE = "PROTECTED_PRODUCTION";
      config[
        role === "RUN_WORKER"
          ? "RUN_CODE_WORKER_ENABLED"
          : "SUBMISSION_WORKER_ENABLED"
      ] = "true";
    }
    configs[role] = config;
    manifests[role] = {
      ...prior,
      releaseId,
      sourceDigest: artifact.sourceDigest,
      protocols: artifact.protocols,
      migrations: artifact.migrations,
      cutover: { ...prior.cutover, epoch, notBefore },
      verification: { ...prior.verification, files: artifact.files },
    };
    const peer = oldControl.peers.find((x) => x.role === role);
    if (!peer) throw Error("CONTROL_ROLE_REQUIRED");
    peers.push({ ...peer, launchId });
  }
  const sets = managedConfigurationSets(base, configs.API);
  await mkdir(directory, { mode: 0o700 });
  await mkdir(resolve(directory, "manifests"), { mode: 0o700 });
  await mkdir(resolve(directory, "host"), { mode: 0o700 });
  const put = (file, bytes) =>
    writeFile(resolve(directory, file), bytes, { mode: 0o600, flag: "wx" });
  await put("protected.preview.json", JSON.stringify(sets.protected, null, 2));
  await put("browsing.json", JSON.stringify(sets.browsing, null, 2));
  const workerBase = { ...(await read(resolve(parent, "host", "worker.env"))) };
  for (const key of runtimeIdentityKeys) delete workerBase[key];
  for (const key of executionFlags) workerBase[key] = "false";
  workerBase.RUNTIME_PROFILE = "PROTECTED_PRODUCTION";
  await put("host/worker.env", envText(workerBase));
  const patchKeys = [
    "RUNTIME_PROFILE",
    ...runtimeIdentityKeys,
    ...executionFlags,
  ];
  const patch = Object.fromEntries(
    patchKeys.map((k) => [k, sets.protected[k]]),
  );
  await put("protected.patch.env", envText(patch));
  await put(
    "browsing.patch.env",
    envText(
      Object.fromEntries(
        ["RUNTIME_PROFILE", ...executionFlags].map((k) => [
          k,
          sets.browsing[k],
        ]),
      ),
    ),
  );
  await put(
    "remove-before-protected.txt",
    sets.removeForProtected.join("\n") + "\n",
  );
  await put(
    "remove-before-browsing.txt",
    sets.removeForBrowsing.join("\n") + "\n",
  );
  for (const [role, name] of roles) {
    await put(
      "manifests/" + name + ".preview.json",
      JSON.stringify(manifests[role], null, 2),
    );
    if (role !== "API")
      await put("host/" + name + ".env", envText(configs[role]));
  }
  await put(
    "distributed-control.preview.private.json",
    JSON.stringify({ ...oldControl, releaseId, epoch, peers }, null, 2),
  );
  await put(
    "rollout-plan.json",
    JSON.stringify(
      {
        releaseId,
        epoch,
        notBefore,
        sourceDigest: artifact.sourceDigest,
        resources: manifests.API.resources,
        launchIds: Object.fromEntries(
          roles.map(([role]) => [role, configs[role].RUNTIME_LAUNCH_ID]),
        ),
        previewOnly: true,
        requiresFreshResourceVerification: true,
        capabilitiesIssued: false,
      },
      null,
      2,
    ),
  );
  await put(
    "READ-ME.txt",
    "OFFLINE PREVIEW ONLY. No activation or live readiness is certified. Existing live issuer must verify fresh resources, populate new Redis run ID/server pins, create the CLOSED epoch and finalize manifests before deployment. Do not upload preview manifests as live readiness evidence. Preserve the browsing rollback files.\n",
  );
  return {
    prepared: true,
    directory,
    releaseId,
    sourceDigest: artifact.sourceDigest,
    privateValuesEmitted: false,
    capabilitiesIssued: false,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv.length !== 6) throw Error();
    console.log(
      JSON.stringify(
        await prepareManagedRollout({
          baseFile: process.argv[2],
          overlayFile: process.argv[3],
          artifactFile: process.argv[4],
          directory: process.argv[5],
        }),
      ),
    );
  } catch {
    console.error("MANAGED_ROLLOUT_PREPARATION_REJECTED; values withheld");
    process.exitCode = 1;
  }
}
