// Secret files become the one process environment snapshot, never CLI arguments.
import { spawn } from "node:child_process";
import { secretEnvironment } from "./secrets.mjs";

const roles = {
  api: ["dist/src/main.js"],
  "run-worker": ["dist/src/worker.js"],
  "submit-worker": ["dist/src/submission-worker.js"],
  "migration-status": ["ops/maintenance.mjs", "status"],
  migrate: ["ops/maintenance.mjs", "migrate"],
  "grant-runtime": ["ops/maintenance.mjs", "grant-runtime"],
  "seed-catalog": ["ops/maintenance.mjs", "seed-catalog"],
};
try {
  const args = roles[process.argv[2]];
  if (
    !args ||
    process.argv.length !== 3 ||
    process.env.NODE_ENV !== "production"
  )
    throw Error("Unsupported production entry point.");
  const env = await secretEnvironment(process.env);
  if (env.APPLICATION_ENV_FILE)
    throw Error("Application env files are forbidden.");
  const child = spawn(process.execPath, args, { env, stdio: "inherit" });
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => child.kill(signal));
  child.once("error", () => {
    console.error("Production child launch failed.");
    process.exitCode = 1;
  });
  child.once("exit", (code, signal) => {
    process.exitCode = code ?? (signal ? 1 : 0);
  });
} catch {
  console.error(
    "Production entry point rejected configuration; details withheld.",
  );
  process.exitCode = 1;
}
