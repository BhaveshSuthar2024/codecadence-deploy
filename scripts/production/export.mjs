// Source-only export. Git history and unrelated working-tree edits never travel.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  readdir,
  lstat,
  access,
} from "node:fs/promises";
import { resolve, relative, sep, join } from "node:path";
import { parseEnv } from "node:util";
import { pathToFileURL } from "node:url";

export function allowedSource(path) {
  if (
    /(^|\/)(\.git|node_modules|dist|dist-worker|test|tests|private|runtime|backups|__pycache__)(\/|$)/.test(
      path,
    ) ||
    /\.spec\.ts$|\.tsbuildinfo$|\.env(?:\.|$)/.test(path)
  )
    return false;
  return (
    ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"].includes(path) ||
    /^apps\/(api|web)\/(package\.json|tsconfig(?:\.[a-z]+)?\.json|nest-cli\.json|next\.config\.ts|next-env\.d\.ts|postcss\.config\.[a-z]+|tailwind\.config\.[a-z]+)$/.test(
      path,
    ) ||
    /^apps\/(api|web)\/src\//.test(path) ||
    /^apps\/web\/public\//.test(path) ||
    /^apps\/api\/database\/(?:migrations\/[^/]+\.ts|(?:data-source|migration-registry|list-migrations)\.ts)$/.test(
      path,
    )
  );
}
export function assertExportContent(path, bytes, known = []) {
  const text = bytes.toString("utf8");
  if (
    known.some((value) => value && bytes.includes(Buffer.from(value))) ||
    /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b|\bxkeysib-[A-Za-z0-9_-]{20,}\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(
      text,
    )
  )
    throw Error("Export secret check failed: " + path);
}
export async function exportSource(root, destination) {
  root = resolve(root);
  destination = resolve(destination);
  const safeRoot = join(root, ".dev-runtime", "production-export") + sep;
  assert.ok(
    destination.startsWith(safeRoot),
    "Export target must be a new ignored production-export directory.",
  );
  await assert.rejects(access(destination), { code: "ENOENT" });
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
  const known = [];
  for (const file of [
    "apps/api/.env",
    "infrastructure/docker/ec2-deploy/judge0.conf",
  ]) {
    try {
      for (const [key, value] of Object.entries(
        parseEnv(await readFile(join(root, file), "utf8")),
      ))
        if (
          /PASSWORD|AUTHN_TOKEN|JUDGE0_AUTH_TOKEN|SECRET_ACCESS_KEY|BREVO_API_KEY/.test(
            key,
          ) &&
          value
        )
          known.push(value);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const files = new Map();
  for (const row of git("ls-tree", "-rz", "--full-tree", "HEAD")
    .toString()
    .split("\0")
    .filter(Boolean)) {
    const [entry, path] = row.split("\t");
    if (!allowedSource(path)) continue;
    assert.match(entry, /^100(?:644|755) blob [a-f0-9]+$/);
    files.set(path, git("show", "HEAD:" + path));
  }
  const overlay = [
    ".gitattributes",
    ".dockerignore",
    "apps/web/next.config.ts",
    "apps/api/src/mail/mail.service.ts",
    "apps/api/src/auth/auth.service.ts",
    "apps/api/src/profiles/profiles.controller.ts",
    "apps/api/src/profiles/profile-api.service.ts",
    "apps/web/src/features/profile/services/profile.service.ts",
    "apps/web/src/features/profile/hooks/use-profile.ts",
    "apps/web/src/features/profile/components/profile-page.tsx",
    "apps/web/src/features/profile/components/profile-overview.tsx",
    "apps/web/src/features/profile/components/profile-activity-calendar.tsx",
    "apps/web/src/lib/query-keys.ts",
    "apps/api/src/config/database-transport.ts",
    "apps/api/src/config/database.config.ts",
    "apps/api/src/config/env.validation.ts",
    "apps/api/src/config/redis-transport.ts",
    "apps/api/src/config/runtime-resource.verifier.ts",
    "apps/api/src/config/runtime-diagnostic.ts",
    "apps/api/src/config/protected-runtime.service.ts",
    "apps/api/src/config/protected-runtime.module.ts",
    "apps/api/src/config/distributed-admission.ts",
    "apps/api/src/config/execution-control.controller.ts",
    "apps/api/src/judging/execution/execution-enqueue.service.ts",
    "apps/api/src/judging/execution/protected-execution.worker.ts",
    "apps/api/src/judging/submissions/submission-creation.service.ts",
    "apps/api/src/judging/submissions/submission-job.processor.ts",
    "apps/api/src/judging/submissions/submission.queue.ts",
    "apps/api/src/config/runtime-manifest.ts",
    "apps/api/src/config/runtime-contracts.ts",
    "apps/api/src/config/runtime-authorization.ts",
    "apps/api/src/config/runtime-profile.validation.ts",
    "apps/api/src/config/production-smoke.ts",
    "apps/api/src/config/execution-integration-preflight.ts",
    "apps/api/src/common/rate-limiting/rate-limit.module.ts",
    "apps/api/database/data-source.ts",
    "pnpm-lock.yaml",
    "package.json",
    "apps/api/package.json",
    "apps/web/package.json",
    "apps/web/deployment.config.ts",
    "apps/web/src/features/problem-workspace/lib/monaco-loader.ts",
    "apps/web/src/features/problem-workspace/components/editor-panel/code-editor.tsx",
    "apps/web/src/features/problem-workspace/components/submissions/submission-source.tsx",
    "apps/api/src/config/http-runtime.config.ts",
    "apps/api/src/judging/execution/execution-queue.module.ts",
    "apps/api/src/judging/execution/execution.queue.ts",
  ];
  for (const directory of ["scripts/production", "infrastructure/production"]) {
    for (const name of await readdir(join(root, directory))) {
      if (
        directory === "scripts/production"
          ? /\.(mjs|sh)$/.test(name) && !/\.test\.mjs$/.test(name)
          : /^(Dockerfile\.(api|web)|compose\.yaml|nginx\.conf\.template|provider-relay\.conf|redis-entrypoint\.sh|production\.env\.example|budget\.example\.json|README\.md)$/.test(
              name,
            )
      )
        overlay.push(directory + "/" + name);
    }
  }
  for (const name of await readdir(join(root, "infrastructure/managed"))) {
    if (
      /^(README\.md|BROWSING\.md|DEPENDENCIES\.md|EXECUTION\.md|REDIS-TLS\.md|Dockerfile\.provider-relay|provider-(?:tunnel|relay)\.service|provider-session-document\.json|neon-grants\.sql|neon-client\.sh|render\.yaml|railway\.(?:run-worker|submit-worker)\.json|vercel\.json|(?:api|web|workers|neon-owner|provider)\.env\.example)$/.test(
        name,
      )
    )
      overlay.push("infrastructure/managed/" + name);
  }
  for (const name of await readdir(
    join(root, "infrastructure/managed/ec2-execution"),
  )) {
    if (
      [
        "PRODUCTION-SMOKE.md",
        "smoke-control-upgrade.sql",
        "smoke-policy.example.json",
      ].includes(name)
    )
      overlay.push("infrastructure/managed/ec2-execution/" + name);
    if (
      /^(?:README\.md|DEPLOYMENT-REVIEW\.md|PREDEPLOY-RELEASE\.md|REGISTRY-RELEASE\.md|TRANSPORT\.md|OPERATOR-SMOKE\.md|compose\.yaml|control-schema\.sql|redis-tls-entrypoint\.sh|(?:host|worker|run-worker|submit-worker|provider-relay)\.env\.example|distributed-control\.example\.json)$/.test(
        name,
      )
    )
      overlay.push("infrastructure/managed/ec2-execution/" + name);
  }
  for (const name of [
    "main.tf",
    "registry.tf",
    "registry-creation-policy.json",
    "registry-publisher-policy.json",
    "console-planning-reads.json",
    "console-provisioning.json",
    "console-self-review.json",
    "USER-POLICY-GAPS.md",
    "backend.hcl.example",
    "backend-policy.json.example",
    "iam-review-policy.json.example",
    "iam-provision-policy.json.example",
    "IAM-REVIEW.md",
    ".terraform.lock.hcl",
    ".gitignore",
  ])
    overlay.push("infrastructure/terraform/execution-host/" + name);
  for (const path of overlay) {
    assert.ok(
      (await lstat(join(root, path))).isFile(),
      "Regular approved source required.",
    );
    files.set(path, await readFile(join(root, path)));
  }
  // Vercel reads configuration from the app root. Include the approved layout
  // in the manifest instead of asking operators to mutate a verified export.
  files.set(
    "apps/web/vercel.json",
    files.get("infrastructure/managed/vercel.json"),
  );
  for (const [path, bytes] of files) assertExportContent(path, bytes, known);
  await mkdir(destination, { recursive: true, mode: 0o700 });
  const manifest = [];
  for (const [path, bytes] of [...files].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const target = resolve(destination, path);
    assert.ok(relative(destination, target).split(sep)[0] !== "..");
    await mkdir(resolve(target, ".."), { recursive: true, mode: 0o755 });
    await writeFile(target, bytes, { mode: 0o644, flag: "wx" });
    manifest.push({
      path,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  const digest = createHash("sha256")
    .update(JSON.stringify(manifest))
    .digest("hex");
  await writeFile(
    join(destination, "SOURCE-MANIFEST.json"),
    JSON.stringify(
      {
        baseCommit: git("rev-parse", "HEAD").toString().trim(),
        sha256: digest,
        files: manifest,
      },
      null,
      2,
    ),
    { mode: 0o644, flag: "wx" },
  );
  return {
    destination,
    files: manifest.length,
    sha256: digest,
    historyIncluded: false,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const target =
    process.argv[2] ?? join(".dev-runtime", "production-export", randomUUID());
  console.log(JSON.stringify(await exportSource(".", target)));
}
