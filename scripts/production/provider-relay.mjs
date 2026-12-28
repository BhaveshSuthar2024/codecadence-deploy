// Transport only. Never issues application capabilities, starts EC2 or retries POSTs.
import http from "node:http";
import https from "node:https";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const allowed = /^\/(about|config_info|languages|submissions)(\/|$)/;
export function createProviderRelay({
  mode,
  tls,
  upstream,
  agent,
  allowedClients = [],
}) {
  const clientPins = Object.freeze([...allowedClients]);
  if (!["ingress", "egress"].includes(mode))
    throw Error("PROVIDER_RELAY_MODE_INVALID");
  const target = new URL(upstream);
  if (
    target.username ||
    target.password ||
    target.pathname !== "/" ||
    target.search ||
    target.hash ||
    (mode === "ingress"
      ? target.protocol !== "http:" || target.hostname !== "127.0.0.1"
      : target.protocol !== "https:")
  )
    throw Error("PROVIDER_RELAY_TARGET_INVALID");
  if (
    mode === "ingress" &&
    (!tls?.requestCert ||
      tls.rejectUnauthorized !== true ||
      !tls.ca ||
      !allowedClients.length)
  )
    throw Error("PROVIDER_RELAY_MTLS_REQUIRED");
  if (
    mode === "egress" &&
    (!(agent instanceof https.Agent) ||
      agent.options.rejectUnauthorized !== true ||
      !agent.options.cert ||
      !agent.options.key ||
      !agent.options.ca ||
      agent.options.servername !== target.hostname)
  )
    throw Error("PROVIDER_RELAY_MTLS_REQUIRED");
  const server = (mode === "ingress" ? https : http).createServer(
    ...(mode === "ingress" ? [tls] : []),
    (req, res) => {
      res.setHeader("Cache-Control", "private, no-store");
      if (mode === "ingress") {
        const peer = req.socket.getPeerCertificate();
        const fingerprint =
          peer.raw && createHash("sha256").update(peer.raw).digest("hex");
        if (!req.socket.authorized || !clientPins.includes(fingerprint)) {
          res.writeHead(403);
          res.end();
          return;
        }
      }
      const route = new URL(req.url, "http://relay.invalid");
      if (
        !["GET", "POST"].includes(req.method) ||
        !allowed.test(route.pathname)
      ) {
        res.writeHead(404);
        res.end();
        return;
      }
      if (
        typeof req.headers["x-auth-token"] !== "string" ||
        !req.headers["x-auth-token"]
      ) {
        res.writeHead(401);
        res.end();
        return;
      }
      const headers = { ...req.headers, host: target.host };
      for (const key of [
        "connection",
        "proxy-authorization",
        "proxy-authenticate",
        "upgrade",
        "keep-alive",
        "te",
        "trailer",
      ])
        delete headers[key];
      const request = (target.protocol === "https:" ? https : http).request(
        {
          protocol: target.protocol,
          hostname: target.hostname,
          port: target.port || undefined,
          path: route.pathname + route.search,
          method: req.method,
          headers,
          agent,
          timeout: 10000,
        },
        (incoming) => {
          if (incoming.statusCode >= 300 && incoming.statusCode < 400) {
            incoming.destroy();
            res.writeHead(502);
            res.end();
            return;
          }
          const responseHeaders = {
            ...incoming.headers,
            "cache-control": "private, no-store",
          };
          delete responseHeaders.connection;
          delete responseHeaders["transfer-encoding"];
          incoming.once("error", () => res.destroy());
          res.writeHead(incoming.statusCode, responseHeaders);
          incoming.pipe(res);
        },
      );
      request.once("timeout", () =>
        request.destroy(Error("PROVIDER_RELAY_TIMEOUT")),
      );
      const deadline = setTimeout(
        () => request.destroy(Error("PROVIDER_RELAY_DEADLINE")),
        10000,
      );
      request.once("close", () => clearTimeout(deadline));
      let bytes = 0;
      req.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) {
          if (!res.headersSent) res.writeHead(413);
          res.end();
          request.destroy();
        }
      });
      request.once("error", () => {
        if (res.destroyed || res.writableEnded) return;
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.once("aborted", () => request.destroy());
      req.once("error", () => request.destroy());
      res.once("close", () => request.destroy());
      // One upstream request only; no redirects, body logging, retry or token substitution.
      req.pipe(request);
    },
  );
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.maxRequestsPerSocket = 100;
  return server;
}

export async function relayConfiguration(env) {
  if (env.PROVIDER_RELAY_APPROVAL !== "APPROVED_PRIVATE_TRANSPORT")
    throw Error("PROVIDER_RELAY_NOT_APPROVED");
  const mode = env.PROVIDER_RELAY_MODE;
  const pem = async (key, secret = false) => {
    const file = env[key],
      inline = env[key.replace(/_FILE$/, "_PEM")];
    if (file && inline) throw Error("PROVIDER_RELAY_SECRET_SOURCE_CONFLICT");
    if (inline) {
      if (Buffer.byteLength(inline) > 65536 || !inline.includes("-----BEGIN "))
        throw Error("PROVIDER_RELAY_SECRET_INVALID");
      return Buffer.from(inline);
    }
    if (!file || !/^\/run\/secrets\/[a-z0-9_-]+$/.test(file))
      throw Error("PROVIDER_RELAY_SECRET_PATH_INVALID");
    const info = await stat(file);
    if (!info.isFile() || info.size > 65536 || (secret && info.mode & 0o077))
      throw Error("PROVIDER_RELAY_SECRET_PERMISSIONS_INVALID");
    return readFile(file);
  };
  if (mode === "ingress") {
    const pins = (env.PROVIDER_ALLOWED_CLIENT_CERT_SHA256 ?? "").split(",");
    if (!pins.length || pins.some((pin) => !/^[a-f0-9]{64}$/.test(pin)))
      throw Error("PROVIDER_RELAY_CLIENT_PINS_INVALID");
    return {
      mode,
      upstream: "http://127.0.0.1:2359",
      allowedClients: pins,
      tls: {
        key: await pem("PROVIDER_SERVER_KEY_FILE", true),
        cert: await pem("PROVIDER_SERVER_CERT_FILE"),
        ca: await pem("PROVIDER_CLIENT_CA_FILE"),
        requestCert: true,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      },
    };
  }
  if (mode !== "egress") throw Error("PROVIDER_RELAY_MODE_INVALID");
  const origin = new URL(env.PROVIDER_RELAY_ORIGIN);
  if (
    origin.protocol !== "https:" ||
    origin.origin !== env.PROVIDER_RELAY_ORIGIN ||
    origin.port ||
    origin.username ||
    origin.password
  )
    throw Error("PROVIDER_RELAY_ORIGIN_INVALID");
  return {
    mode,
    upstream: origin.origin,
    agent: new https.Agent({
      key: await pem("PROVIDER_CLIENT_KEY_FILE", true),
      cert: await pem("PROVIDER_CLIENT_CERT_FILE"),
      ca: await pem("PROVIDER_SERVER_CA_FILE"),
      servername: origin.hostname,
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
      keepAlive: true,
    }),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const configuration = await relayConfiguration(process.env);
    const server = createProviderRelay(configuration);
    const port =
      configuration.mode === "ingress"
        ? Number(process.env.PORT ?? 8443)
        : 2358;
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw Error("PROVIDER_RELAY_PORT_INVALID");
    server.on("error", () => {
      console.error("Provider relay failed; transport closed.");
      process.exitCode = 1;
    });
    server.listen(port, configuration.mode === "ingress" ? "0.0.0.0" : "::");
    const close = () => {
      server.close();
      server.closeIdleConnections();
      configuration.agent?.destroy();
    };
    process.once("SIGTERM", close);
    process.once("SIGINT", close);
  } catch {
    console.error(
      "Provider relay startup rejected. Private configuration values withheld.",
    );
    process.exitCode = 1;
  }
}
