import { createRequire } from "node:module";
import { resolve } from "node:path";
import { assertWebVersion } from "./web-entrypoint.mjs";

// Run from apps/web, as configured in Vercel. No credentials or network access.
const require = createRequire(resolve("package.json"));
assertWebVersion(require("next/package.json").version);
const upstream = new URL(process.env.API_PROXY_ORIGIN);
if (
  process.env.NEXT_PUBLIC_API_URL !== "/api/v1" ||
  upstream.protocol !== "https:" ||
  upstream.port !== "" ||
  upstream.origin !== process.env.API_PROXY_ORIGIN ||
  !/^[a-z0-9-]+\.onrender\.com$/.test(upstream.hostname)
)
  throw Error(
    "Managed frontend requires the fixed same-origin Render API proxy.",
  );
