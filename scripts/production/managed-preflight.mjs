// Explicit offline preflight. No consumers, authority issuance or network calls.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { X509Certificate } from "node:crypto";
import { parseEnv } from "node:util";
import { managedLaunch, managedFailureDiagnostic } from "./managed.mjs";
import { diagnoseManagedProviderRelay } from "./provider-relay.mjs";

export const runtimeIdentityKeys = Object.freeze([
  "RUNTIME_RELEASE_ID",
  "RUNTIME_LAUNCH_ID",
  "RUNTIME_SOURCE_DIGEST",
  "RUNTIME_MANIFEST_PATH",
  "RUNTIME_POSTGRES_RESOURCE_ID",
  "RUNTIME_REDIS_RESOURCE_ID",
  "RUNTIME_PROVIDER_RESOURCE_ID",
  "RUNTIME_CUTOVER_EPOCH",
  "RUNTIME_CUTOVER_AT",
]);
export const executionFlags = Object.freeze([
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
]);
export const staleAuthorizationKeys = Object.freeze([
  "EXECUTION_INTEGRATION_PROFILE",
  "EXECUTION_INTEGRATION_POSTGRES_MARKER",
  "EXECUTION_INTEGRATION_REDIS_MARKER",
  "EXECUTION_INTEGRATION_MANIFEST_PATH",
  "EXECUTION_INTEGRATION_READINESS_DIR",
  "EXECUTION_INTEGRATION_LAUNCH_ID",
  "EXECUTION_INTEGRATION_REDIS_VERIFY_USERNAME",
  "EXECUTION_INTEGRATION_REDIS_VERIFY_PASSWORD",
  "SUBMISSION_QUOTA_SCHEMA_TESTS",
  "SUBMISSION_QUOTA_SCHEMA_DATABASE_URL",
  "RATE_LIMIT_TEST_REDIS_ISOLATED",
  "RATE_LIMIT_TEST_REDIS_URL",
  "REDIS_COMPATIBILITY_TEST_ISOLATED",
  "REDIS_COMPATIBILITY_TEST_URL",
  "DATABASE_URL",
  "PGHOST",
  "PGPORT",
  "PGDATABASE",
  "PGUSER",
  "PGPASSWORD",
  "PGOPTIONS",
  "PGSSLMODE",
  "PGAPPNAME",
  "PGCONNECT_TIMEOUT",
  "PGCLIENTENCODING",
  "REDIS_URL",
]);
export function managedConfigurationSets(base, overlay) {
  const browsing = { ...base, RUNTIME_PROFILE: "DISABLED" },
    protectedEnv = { ...base, ...overlay };
  delete browsing.EXECUTION_SMOKE_POLICY_FILE;
  delete protectedEnv.EXECUTION_SMOKE_POLICY_FILE;
  for (const key of [...runtimeIdentityKeys, ...staleAuthorizationKeys])
    delete browsing[key];
  for (const key of staleAuthorizationKeys) delete protectedEnv[key];
  for (const key of executionFlags) browsing[key] = "false";
  for (const key of executionFlags)
    protectedEnv[key] = [
      "RUN_CODE_RECOVERY_ENABLED",
      "SUBMISSION_DISPATCH_ENABLED",
      "SUBMISSION_RECONCILIATION_ENABLED",
    ].includes(key)
      ? "true"
      : "false";
  protectedEnv.RUNTIME_PROFILE = "PROTECTED_PRODUCTION";
  return {
    browsing,
    protected: protectedEnv,
    removeForBrowsing: [
      ...runtimeIdentityKeys,
      ...staleAuthorizationKeys,
      "EXECUTION_SMOKE_POLICY_FILE",
    ],
    removeForProtected: [
      ...staleAuthorizationKeys,
      "EXECUTION_SMOKE_POLICY_FILE",
    ],
  };
}
/** Explicitly prepares ceilings only; startup remains CLOSED until signed activation. */
export function managedSmokeConfigurationSet(base, overlay, policyFile) {
  if (!/^\/(?:etc|run)\/secrets\/[a-zA-Z0-9_.-]+$/.test(policyFile ?? ""))
    throw Error("SMOKE_POLICY_MOUNT_REQUIRED");
  const sets = managedConfigurationSets(base, overlay);
  sets.protected.EXECUTION_SMOKE_POLICY_FILE = policyFile;
  sets.protected.RUN_CODE_ADMISSION_ENABLED = "true";
  sets.protected.SUBMISSION_ADMISSION_ENABLED = "true";
  sets.removeForProtected = sets.removeForProtected.filter(
    (k) => k !== "EXECUTION_SMOKE_POLICY_FILE",
  );
  return sets;
}

export async function preflightManagedEnvironment(environment) {
  let stage = "MANAGED_CONFIG",
    reason;
  try {
    managedLaunch("api", environment);
    for (const key of staleAuthorizationKeys)
      if (environment[key] !== undefined)
        throw Error("STALE_AUTHORIZATION_KEY");
    if (environment.RUNTIME_PROFILE === "DISABLED") {
      if (runtimeIdentityKeys.some((key) => environment[key] !== undefined))
        throw Error("STALE_RUNTIME_IDENTITY");
      if (executionFlags.some((key) => environment[key] !== "false"))
        throw Error("BROWSING_FLAGS_NOT_CLOSED");
    }
    stage = "APPLICATION_CONFIG";
    const { loadBootstrapConfiguration } =
      await import("../dist/src/config/runtime-bootstrap.configuration.js");
    const { ConfigService } = await import("@nestjs/config");
    const context = await loadBootstrapConfiguration("API", environment);
    stage = "DATABASE_CONFIG";
    const { createDatabaseOptions } =
      await import("../dist/src/config/database.config.js");
    const database = createDatabaseOptions(
      new ConfigService({ ...context.environment }),
    );
    if (
      database.ssl?.rejectUnauthorized !== true ||
      database.ssl?.minVersion !== "TLSv1.2" ||
      database.synchronize !== false ||
      database.migrationsRun !== false
    )
      throw Error("DATABASE_OPTIONS_REJECTED");
    stage = "EXTRA_CA_MOUNT";
    if (environment.NODE_EXTRA_CA_CERTS) {
      const bundle = await readFile(environment.NODE_EXTRA_CA_CERTS, "utf8");
      const certs = bundle.match(
        /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g,
      );
      if (!certs?.length || bundle.includes("PRIVATE KEY"))
        throw Error("INVALID_EXTRA_CA");
      for (const cert of certs)
        if (!new X509Certificate(cert).ca) throw Error("INVALID_EXTRA_CA");
    }
    if (context.snapshot.profile === "PROTECTED_PRODUCTION") {
      stage = "MANIFEST_RELEASE";
      const { loadMigrationCatalog } =
        await import("../dist/database/migration-registry.js");
      const { validateRuntimeManifest, runtimeDigest } =
        await import("../dist/src/config/runtime-manifest.js");
      const { RuntimeResourceVerifier } =
        await import("../dist/src/config/runtime-resource.verifier.js");
      const manifest = validateRuntimeManifest(
        JSON.parse(await readFile(context.snapshot.manifestPath, "utf8")),
        context.snapshot,
        (await loadMigrationCatalog()).map((x) => x.name),
      );
      await new RuntimeResourceVerifier(
        context.snapshot,
        undefined,
        manifest,
        manifest.migrations,
        [],
      ).verifyRelease();
      stage = "SUBMISSION_REDIS_CONFIG";
      const { createSubmissionRedisConnection } =
        await import("../dist/src/judging/submissions/submission.queue.js");
      const { assertRedisTransportOptions, redisTransport } =
        await import("../dist/src/config/redis-transport.js");
      const options = createSubmissionRedisConnection(
        new ConfigService({ ...context.environment }),
      );
      const transport = redisTransport(context.environment);
      assertRedisTransportOptions(options, transport);
      if (
        runtimeDigest(transport) !==
        runtimeDigest(manifest.verification.redis.transport)
      )
        throw Error("REDIS_TRANSPORT_DISAGREEMENT");
      if (context.snapshot.permissions.some((x) => x.endsWith("_ADMIT"))) {
        stage = "SMOKE_POLICY";
        const { readSmokePolicy, validateSmokePolicy } =
          await import("../dist/src/config/production-smoke.js");
        if (!environment.EXECUTION_SMOKE_POLICY_FILE)
          throw Error("ADMISSION_NOT_CLOSED");
        const policy = validateSmokePolicy(
          await readSmokePolicy(environment.EXECUTION_SMOKE_POLICY_FILE),
          context.snapshot,
          manifest.operatorSmokePolicySha256,
        );
        if (
          policy.peers.find((p) => p.role === "API")?.key !==
          environment.EXECUTION_CONTROL_KEY
        )
          throw Error("SMOKE_POLICY_KEY_MISMATCH");
      }
    }
    stage = "PROVIDER_SECRET_MOUNTS";
    const diagnostic = await diagnoseManagedProviderRelay(environment);
    if (diagnostic.reason !== "PROVIDER_RELAY_VALIDATION_PASSED") {
      reason = diagnostic.reason;
      throw Error("MOUNT_REJECTED");
    }
    return {
      type: "CODECADENCE_MANAGED_PREFLIGHT",
      passed: true,
      profile: context.snapshot.profile,
      scope: "OFFLINE_CONFIG_RELEASE_AND_MOUNTS_ONLY",
      capabilitiesIssued: false,
    };
  } catch (error) {
    const managed = managedFailureDiagnostic(error);
    return {
      type: "CODECADENCE_MANAGED_PREFLIGHT",
      passed: false,
      stage,
      code:
        reason ??
        (managed.code !== "MANAGED_LAUNCH_INTERNAL_ERROR"
          ? managed.code
          : "PREFLIGHT_REJECTED"),
      capabilitiesIssued: false,
    };
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv.length !== 3) throw Error();
    const text = (await readFile(process.argv[2], "utf8")).replace(
      /^\uFEFF/,
      "",
    );
    const input = text.trimStart().startsWith("{")
      ? JSON.parse(text)
      : parseEnv(text);
    const report = await preflightManagedEnvironment(input);
    console.log(JSON.stringify(report));
    if (!report.passed) process.exitCode = 1;
  } catch {
    console.error("CODECADENCE_MANAGED_PREFLIGHT_INPUT_REJECTED");
    process.exitCode = 1;
  }
}
