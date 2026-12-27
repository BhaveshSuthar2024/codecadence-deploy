import type { NextConfig } from "next";
import path from "node:path";
import { apiProxyRewrites } from "./deployment.config";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  async rewrites() {
    return apiProxyRewrites(process.env.API_PROXY_ORIGIN);
  },
  async headers() {
    return [
      {
        source: "/api/v1/:path*",
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      },
      {
        source: "/(.*)",
        headers: [
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
