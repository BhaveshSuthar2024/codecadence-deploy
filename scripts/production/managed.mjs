// Managed hosting preparation: browse-only API, never a production activation bypass.
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function managedLaunch(role, env) {
  if (role !== "api")
    throw Error(
      "Managed judging workers are blocked pending Redis and runtime authorization verification.",
    );
  if (env.NODE_ENV !== "production" || env.RUNTIME_PROFILE !== "DISABLED")
    throw Error(
      "Managed preparation supports only the disabled production profile.",
    );
  const flags = [
    "RUN_CODE_ADMISSION_ENABLED",
    "RUN_CODE_WORKER_ENABLED",
    "RUN_CODE_RECOVERY_ENABLED",
    "SUBMISSION_ADMISSION_ENABLED",
    "SUBMISSION_LOCAL_ENABLED",
    "SUBMISSION_WORKER_ENABLED",
    "SUBMISSION_DISPATCH_ENABLED",
    "SUBMISSION_RECONCILIATION_ENABLED",
    "EXECUTION_PROTECTED_INTEGRATION_ENABLED",
    "EXECUTION_PROTECTED_ENQUEUE_ENABLED",
  ];
  if (
    flags.some(
      (key) =>
        env[key] !== undefined && env[key] !== "" && env[key] !== "false",
    )
  )
    throw Error("Managed preparation cannot enable execution or recovery.");
  if (
    env.DB_TLS_MODE !== "VERIFY_FULL" ||
    !/^[a-z0-9.-]+\.neon\.tech$/.test(env.DB_HOST ?? "") ||
    !env.DB_PASSWORD ||
    env.DB_PASSWORD === "REPLACE_IN_DASHBOARD"
  )
    throw Error("Managed API requires authenticated Neon with verified TLS.");
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0" || env.APPLICATION_ENV_FILE)
    throw Error("Unsafe environment loading or TLS override rejected.");
  const origin = new URL(env.FRONTEND_URL);
  if (origin.protocol !== "https:" || origin.origin !== env.FRONTEND_URL)
    throw Error("An exact trusted HTTPS frontend origin is required.");
  return ["dist/src/main.js"];
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv.length !== 3) throw Error();
    const args = managedLaunch(process.argv[2], process.env);
    const child = spawn(process.execPath, args, {
      env: process.env,
      stdio: "inherit",
    });
    for (const signal of ["SIGTERM", "SIGINT"])
      process.on(signal, () => child.kill(signal));
    child.once("error", () => {
      console.error("Managed application launch failed.");
      process.exitCode = 1;
    });
    child.once("exit", (code, signal) => {
      process.exitCode = code ?? (signal ? 1 : 0);
    });
  } catch {
    console.error(
      "Managed launch blocked; review the managed deployment compatibility report.",
    );
    process.exitCode = 1;
  }
}
