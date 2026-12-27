// Fail closed for the known vulnerable version; dependency review is still required.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

export function assertWebVersion(version) {
  if (version !== "15.5.31")
    throw Error(
      "Public frontend startup blocked: patch and audit Next.js before release.",
    );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const require = createRequire(import.meta.url);
  assertWebVersion(require("next/package.json").version);
  await import("../server.js");
}
