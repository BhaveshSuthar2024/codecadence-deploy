import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { pathToFileURL } from "node:url";

export function publicOrigin(config) {
  const host = config.PUBLIC_HOST;
  assert.match(host ?? "", /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/);
  assert.ok(host.includes(".") && !host.includes(".."));
  assert.equal(config.PUBLIC_ORIGIN, "https://" + host);
  return config.PUBLIC_ORIGIN;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const config = parseEnv(await readFile(process.argv[2], "utf8"));
  publicOrigin(config);
  assert.ok(config.DEPLOY_RUNTIME_DIR?.startsWith("/opt/codecadence/private/"));
  await mkdir(config.DEPLOY_RUNTIME_DIR, { recursive: true, mode: 0o700 });
  const template = await readFile(
    "infrastructure/production/nginx.conf.template",
    "utf8",
  );
  await writeFile(
    resolve(config.DEPLOY_RUNTIME_DIR, "nginx.conf"),
    template.replaceAll("@@PUBLIC_HOST@@", config.PUBLIC_HOST),
    { mode: 0o644 },
  );
  console.log(
    "Rendered trusted-origin proxy configuration; TLS files remain private.",
  );
}
