// Managed hosting preparation: browse-only API, never a production activation bypass.
import { spawn } from "node:child_process";
import {
  startManagedProviderRelay,
  providerRelayFailureDiagnostic,
  diagnoseManagedProviderRelay,
} from "./provider-relay.mjs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

class ManagedLaunchError extends Error {
  constructor(code, variables, message, reason) {
    super(message);
    this.code = code;
    this.variables = Object.freeze(variables);
    this.reason = reason;
  }
}

export function managedFailureDiagnostic(error) {
  return error instanceof ManagedLaunchError
    ? {
        code: error.code,
        variables: error.variables,
        ...(error.reason ? { reason: error.reason } : {}),
      }
    : { code: "MANAGED_LAUNCH_INTERNAL_ERROR", variables: [] };
}

export function managedLaunch(role, env) {
  if (role !== "api")
    throw new ManagedLaunchError(
      "MANAGED_ROLE_BLOCKED",
      [],
      "Managed judging workers are blocked pending Redis and runtime authorization verification.",
    );
  if (env.NODE_ENV !== "production")
    throw new ManagedLaunchError(
      "MANAGED_NODE_ENV_INVALID",
      ["NODE_ENV"],
      "Managed preparation supports only the disabled production profile.",
    );
  const closedProtected =
    env.RUNTIME_PROFILE === "PROTECTED_PRODUCTION" &&
    /^[a-f0-9]{64}$/.test(env.EXECUTION_CONTROL_KEY ?? "") &&
    env.EXECUTION_REDIS_TLS === "true" &&
    [
      "RUNTIME_RELEASE_ID",
      "RUNTIME_LAUNCH_ID",
      "RUNTIME_SOURCE_DIGEST",
      "RUNTIME_MANIFEST_PATH",
      "RUNTIME_POSTGRES_RESOURCE_ID",
      "RUNTIME_REDIS_RESOURCE_ID",
      "RUNTIME_PROVIDER_RESOURCE_ID",
      "RUNTIME_CUTOVER_EPOCH",
      "RUNTIME_CUTOVER_AT",
    ].every((k) => Boolean(env[k])) &&
    ([env.RUN_CODE_ADMISSION_ENABLED, env.SUBMISSION_ADMISSION_ENABLED].every(
      (v) => v === "false",
    ) ||
      (env.EXECUTION_SMOKE_POLICY_FILE &&
        /^\/(?:etc|run)\/secrets\/[a-zA-Z0-9_.-]+$/.test(
          env.EXECUTION_SMOKE_POLICY_FILE,
        ) &&
        env.RUN_CODE_ADMISSION_ENABLED === "true" &&
        env.SUBMISSION_ADMISSION_ENABLED === "true"));
  if (env.RUNTIME_PROFILE !== "DISABLED" && !closedProtected)
    throw new ManagedLaunchError(
      "MANAGED_RUNTIME_PROFILE_INVALID",
      ["RUNTIME_PROFILE"],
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
  const closedRecovery = new Set([
    "RUN_CODE_RECOVERY_ENABLED",
    "SUBMISSION_DISPATCH_ENABLED",
    "SUBMISSION_RECONCILIATION_ENABLED",
  ]);
  if (closedProtected && env.EXECUTION_SMOKE_POLICY_FILE) {
    closedRecovery.add("RUN_CODE_ADMISSION_ENABLED");
    closedRecovery.add("SUBMISSION_ADMISSION_ENABLED");
  }
  const invalidFlags = flags
    .filter(
      (key) =>
        env[key] !== undefined && env[key] !== "" && env[key] !== "false",
    )
    .filter(
      (key) =>
        !(closedProtected && closedRecovery.has(key) && env[key] === "true"),
    );
  if (invalidFlags.length)
    throw new ManagedLaunchError(
      "MANAGED_EXECUTION_FLAG_INVALID",
      invalidFlags,
      "Managed preparation cannot enable execution or recovery.",
    );
  for (const [invalid, code, variable] of [
    [
      env.DB_TLS_MODE !== "VERIFY_FULL",
      "MANAGED_DB_TLS_MODE_INVALID",
      "DB_TLS_MODE",
    ],
    [
      !/^[a-z0-9.-]+\.neon\.tech$/.test(env.DB_HOST ?? ""),
      "MANAGED_DB_HOST_INVALID",
      "DB_HOST",
    ],
    [!env.DB_PASSWORD, "MANAGED_DB_PASSWORD_MISSING", "DB_PASSWORD"],
    [
      env.DB_PASSWORD === "REPLACE_IN_DASHBOARD",
      "MANAGED_DB_PASSWORD_PLACEHOLDER",
      "DB_PASSWORD",
    ],
  ])
    if (invalid)
      throw new ManagedLaunchError(
        code,
        [variable],
        "Managed API requires authenticated Neon with verified TLS.",
      );
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw new ManagedLaunchError(
      "MANAGED_TLS_OVERRIDE_FORBIDDEN",
      ["NODE_TLS_REJECT_UNAUTHORIZED"],
      "Unsafe environment loading or TLS override rejected.",
    );
  if (env.APPLICATION_ENV_FILE)
    throw new ManagedLaunchError(
      "MANAGED_ENV_FILE_FORBIDDEN",
      ["APPLICATION_ENV_FILE"],
      "Unsafe environment loading or TLS override rejected.",
    );
  let origin;
  try {
    origin = new URL(env.FRONTEND_URL);
  } catch {
    throw new ManagedLaunchError(
      "MANAGED_FRONTEND_URL_INVALID",
      ["FRONTEND_URL"],
      "An exact trusted HTTPS frontend origin is required.",
    );
  }
  if (origin.protocol !== "https:" || origin.origin !== env.FRONTEND_URL)
    throw new ManagedLaunchError(
      "MANAGED_FRONTEND_URL_INVALID",
      ["FRONTEND_URL"],
      "An exact trusted HTTPS frontend origin is required.",
    );
  if (!["smtp", "brevo"].includes(env.MAIL_TRANSPORT))
    throw new ManagedLaunchError(
      "MANAGED_MAIL_TRANSPORT_INVALID",
      ["MAIL_TRANSPORT"],
      "Select an explicit supported mail transport.",
    );
  if (!env.MAIL_FROM || /[\r\n\0]/.test(env.MAIL_FROM))
    throw new ManagedLaunchError(
      "MANAGED_MAIL_FROM_INVALID",
      ["MAIL_FROM"],
      "Configure one approved sender privately.",
    );
  if (env.MAIL_TRANSPORT === "brevo") {
    if (
      !/^([^<>\r\n]+\s*<)?[^<>\s@,;]+@[^<>\s@,;]+\.[^<>\s@,;]+>?$/.test(
        env.MAIL_FROM,
      )
    )
      throw new ManagedLaunchError(
        "MANAGED_MAIL_FROM_INVALID",
        ["MAIL_FROM"],
        "Configure one approved sender privately.",
      );
    if (
      !env.BREVO_API_KEY ||
      !env.BREVO_API_KEY.trim() ||
      /[\r\n\0]/.test(env.BREVO_API_KEY) ||
      /REPLACE|PLACEHOLDER|^<.*>$/.test(env.BREVO_API_KEY)
    )
      throw new ManagedLaunchError(
        "MANAGED_BREVO_KEY_INVALID",
        ["BREVO_API_KEY"],
        "Configure the Brevo API credential privately.",
      );
  } else {
    const missing = ["MAIL_HOST", "MAIL_USER", "MAIL_PASSWORD"].filter(
      (key) => !env[key],
    );
    const port = Number(env.MAIL_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      missing.push("MAIL_PORT");
    if (missing.length)
      throw new ManagedLaunchError(
        "MANAGED_SMTP_CONFIGURATION_INVALID",
        missing,
        "SMTP settings are required only for SMTP transport.",
      );
  }
  return ["dist/src/main.js"];
}

export async function launchManaged(role, env, spawnChild = spawn) {
  const args = managedLaunch(role, env);
  let transport;
  if (env.RUNTIME_PROFILE === "DISABLED") {
    // Observations cannot issue runtime capabilities or block the browsing child.
    try {
      console.log(JSON.stringify(await diagnoseManagedProviderRelay(env)));
    } catch {
      /* Diagnostic/logging failure is deliberately non-fatal. */
    }
  }
  if (env.RUNTIME_PROFILE === "PROTECTED_PRODUCTION") {
    try {
      transport = await startManagedProviderRelay(env);
    } catch (error) {
      const detail = providerRelayFailureDiagnostic(error);
      throw new ManagedLaunchError(
        "MANAGED_PROVIDER_TRANSPORT_REJECTED",
        detail.variables.length
          ? detail.variables
          : [
              "JUDGE0_URL",
              "PROVIDER_RELAY_APPROVAL",
              "PROVIDER_RELAY_MODE",
              "PROVIDER_RELAY_ORIGIN",
              "PROVIDER_CLIENT_KEY_FILE",
              "PROVIDER_CLIENT_CERT_FILE",
              "PROVIDER_SERVER_CA_FILE",
            ],
        "Verified provider transport is required before protected bootstrap.",
        detail.code,
      );
    }
  }
  let child,
    finished = false,
    stopping = false;
  try {
    child = spawnChild(process.execPath, args, { env, stdio: "inherit" });
  } catch {
    await transport?.close();
    throw new ManagedLaunchError(
      "MANAGED_CHILD_START_FAILED",
      [],
      "Managed child unavailable.",
    );
  }
  const shutdown = () => {
    if (!stopping && !finished) {
      stopping = true;
      child.kill("SIGTERM");
    }
  };
  transport?.server.on("error", shutdown);
  transport?.server.on("close", () => {
    if (!finished) shutdown();
  });
  const completion = new Promise((resolve) => {
    const finish = async (code) => {
      if (finished) return;
      finished = true;
      try {
        await transport?.close();
      } catch {
        code = 1;
      }
      resolve(code);
    };
    child.once("error", () => finish(1));
    child.once("exit", (code, signal) => finish(code ?? (signal ? 1 : 0)));
  });
  return { child, transport, shutdown, completion };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv.length !== 3)
      throw new ManagedLaunchError(
        "MANAGED_ARGUMENTS_INVALID",
        [],
        "Exactly one managed application role is required.",
      );
    const runtime = await launchManaged(process.argv[2], process.env);
    for (const signal of ["SIGTERM", "SIGINT"])
      process.on(signal, runtime.shutdown);
    process.exitCode = await runtime.completion;
  } catch (error) {
    const diagnostic = managedFailureDiagnostic(error);
    console.error(
      `Managed launch blocked; code=${diagnostic.code}; variables=${diagnostic.variables.join(",") || "none"}${diagnostic.reason ? "; reason=" + diagnostic.reason : ""}. Configuration values withheld.`,
    );
    process.exitCode = 1;
  }
}
