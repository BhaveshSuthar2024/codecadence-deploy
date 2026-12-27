/** Fixed server-side upstream, never derived from a browser header or URL. */
export function apiProxyRewrites(origin: string | undefined) {
  if (!origin) return [];
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    url.port !== "" ||
    url.protocol !== "https:" ||
    !/^[a-z0-9-]+\.onrender\.com$/.test(url.hostname)
  )
    throw new Error(
      "API_PROXY_ORIGIN must be the exact HTTPS Render service origin.",
    );
  return [{ source: "/api/v1/:path*", destination: `${origin}/api/v1/:path*` }];
}
