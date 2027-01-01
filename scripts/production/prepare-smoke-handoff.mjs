// File-only adapter for the existing CLOSED issuer. No database/network access.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
export async function prepareHandoffFiles(inputFile, outputDirectory) {
  if (!path.isAbsolute(inputFile) || !path.isAbsolute(outputDirectory))
    throw Error("SMOKE_PRIVATE_PATHS_REQUIRED");
  const { prepareSmokeHandoff } =
    await import("../dist/src/config/production-smoke.js");
  const { managedSmokeConfigurationSet } =
    await import("./managed-preflight.mjs");
  const input = JSON.parse(await fs.readFile(inputFile, "utf8"));
  const prepared = prepareSmokeHandoff(input);
  const sets = managedSmokeConfigurationSet(
    input.apiEnvironment,
    prepared.apiEnvironment,
    prepared.apiEnvironment.EXECUTION_SMOKE_POLICY_FILE,
  );
  await fs.mkdir(outputDirectory, { mode: 0o700 });
  const put = (file, bytes) =>
    fs.writeFile(path.join(outputDirectory, file), bytes, {
      flag: "wx",
      mode: 0o600,
    });
  const env =
    Object.entries(sets.protected)
      .map(([k, v]) => {
        if (typeof v !== "string" || v.includes('"') || v.includes("\0"))
          throw Error("SMOKE_ENV_ENCODING_REJECTED");
        return k + '="' + v + '"';
      })
      .join("\n") + "\n";
  if (
    JSON.stringify(Object.entries(parseEnv(env)).sort()) !==
    JSON.stringify(Object.entries(sets.protected).sort())
  )
    throw Error("SMOKE_ENV_ROUNDTRIP_REJECTED");
  await put("runtime-api.env", env);
  await put(
    "runtime-api.environment.private.json",
    JSON.stringify(sets.protected),
  );
  await put("runtime-api.json", JSON.stringify(prepared.manifest));
  await put("smoke-policy.json", JSON.stringify(prepared.policy));
  await put(
    "distributed-control.private.json",
    JSON.stringify(prepared.control),
  );
  await put(
    "remove-before-smoke.txt",
    sets.removeForProtected.join("\n") + "\n",
  );
  return {
    prepared: true,
    epochCreated: false,
    admissionActivated: false,
    credentialsChanged: false,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  if (process.argv.length !== 4) process.exitCode = 1;
  else
    prepareHandoffFiles(process.argv[2], process.argv[3])
      .then((r) => console.log(JSON.stringify(r)))
      .catch(() => {
        console.error("SMOKE_HANDOFF_REJECTED");
        process.exitCode = 1;
      });
}
