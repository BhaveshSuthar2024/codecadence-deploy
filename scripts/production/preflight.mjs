import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parseEnv } from "node:util";
import { publicOrigin } from "./render.mjs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { assertWebVersion } from "./web-entrypoint.mjs";

export function monthlyEstimate(budget) {
  for (const key of [
    "maximumMonthlyInr",
    "planningInrPerUsd",
    "taxMultiplier",
    "fixedAwsMonthlyUsd",
    "oracleMonthlyInr",
    "domainMonthlyInr",
    "mailAndBackupsMonthlyInr",
    "contingencyInr",
    "judge0HoursPerMonth",
    "judge0ComputeUsdPerHour",
    "judge0Ipv4UsdPerHour",
  ])
    assert.ok(
      typeof budget[key] === "number" &&
        Number.isFinite(budget[key]) &&
        budget[key] >= 0,
      "Unverified budget input: " + key,
    );
  assert.equal(budget.maximumMonthlyInr, 1000);
  assert.ok(budget.planningInrPerUsd > 0 && budget.taxMultiplier >= 1);
  const total =
    (budget.fixedAwsMonthlyUsd +
      budget.judge0HoursPerMonth *
        (budget.judge0ComputeUsdPerHour + budget.judge0Ipv4UsdPerHour)) *
      budget.planningInrPerUsd *
      budget.taxMultiplier +
    budget.oracleMonthlyInr +
    budget.domainMonthlyInr +
    budget.mailAndBackupsMonthlyInr +
    budget.contingencyInr;
  assert.ok(total <= 1000, "Monthly budget exceeds INR 1000.");
  return Math.ceil(total * 100) / 100;
}
export function sourceReadiness(config, webPackage, lock) {
  publicOrigin(config);
  assert.ok(
    !config.PUBLIC_HOST.endsWith(".invalid"),
    "A real controlled HTTPS hostname is required.",
  );
  for (const key of [
    "NODE_IMAGE",
    "POSTGRES_IMAGE",
    "REDIS_IMAGE",
    "PROXY_IMAGE",
  ])
    assert.match(
      config[key] ?? "",
      /@sha256:[a-f0-9]{64}$/,
      "Pin reviewed multi-architecture images: " + key,
    );
  assert.ok(
    config.GOOGLE_CLIENT_ID?.endsWith(".apps.googleusercontent.com") &&
      !config.GOOGLE_CLIENT_ID.includes("REPLACE"),
  );
  // A known vulnerable pinned dependency must not be hidden by containerization.
  assertWebVersion(webPackage.dependencies.next);
  assert.equal(
    config.SECURITY_REVIEW_LOCK_SHA256,
    createHash("sha256").update(lock).digest("hex"),
    "A reviewed dependency audit bound to the frozen lockfile is required.",
  );
  assert.equal(
    config.DATABASE_OPERATION_APPROVAL,
    "NOT_APPROVED",
    "Revoke one-shot maintenance approval before public startup.",
  );
  return { executionAdmission: "DISABLED", globalOutstandingCapacity: 0 };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const config = parseEnv(await readFile(process.argv[2], "utf8"));
    const result = sourceReadiness(
      config,
      JSON.parse(await readFile("apps/web/package.json", "utf8")),
      await readFile("pnpm-lock.yaml"),
    );
    const estimate = monthlyEstimate(
      JSON.parse(await readFile(config.BUDGET_REVIEW_FILE, "utf8")),
    );
    console.log(
      JSON.stringify({
        readyForBrowseOnly: true,
        ...result,
        estimatedMonthlyInr: estimate,
      }),
    );
  } catch (error) {
    console.error(String(error.message));
    process.exitCode = 1;
  }
}
