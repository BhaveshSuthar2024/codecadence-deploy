// Transport only. Never issues application capabilities, starts EC2 or retries POSTs.
import http from "node:http";
import https from "node:https";
import {
  readFile,
  stat,
  lstat,
  realpath,
  open,
  readlink,
  access,
  mkdtemp,
  writeFile,
  unlink,
  rmdir,
} from "node:fs/promises";
import { createHash, X509Certificate, createPublicKey } from "node:crypto";
import { resolve, join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { isIP } from "node:net";
import { checkServerIdentity, createSecureContext } from "node:tls";
import { pathToFileURL } from "node:url";
import { constants as filesystemConstants } from "node:fs";

const allowed = /^\/(about|config_info|languages|submissions)(\/|$)/;
export const CANONICAL_PROVIDER_URL = "http://127.0.0.1:2359";
const relayReasons = new Set([
  "PROVIDER_RELAY_NOT_APPROVED",
  "PROVIDER_RELAY_MODE_INVALID",
  "PROVIDER_RELAY_TARGET_INVALID",
  "PROVIDER_RELAY_MTLS_REQUIRED",
  "PROVIDER_RELAY_SECRET_SOURCE_CONFLICT",
  "PROVIDER_RELAY_SECRET_INVALID",
  "PROVIDER_RELAY_SECRET_PATH_INVALID",
  "PROVIDER_RELAY_SECRET_PERMISSIONS_INVALID",
  "PROVIDER_RELAY_CLIENT_PINS_INVALID",
  "PROVIDER_RELAY_ORIGIN_INVALID",
  "PROVIDER_RELAY_CANONICAL_ENDPOINT_REQUIRED",
  "PROVIDER_RELAY_MOUNT_REQUIRED",
  "PROVIDER_RELAY_MOUNT_PATH_INVALID",
  "PROVIDER_RELAY_MOUNT_SYMLINK",
  "PROVIDER_RELAY_MOUNT_BOUNDARY_INVALID",
  "PROVIDER_RELAY_MOUNT_OWNERSHIP_INVALID",
  "PROVIDER_RELAY_MOUNT_PERMISSIONS_INVALID",
  "PROVIDER_RELAY_MOUNT_CHANGED",
  "PROVIDER_RELAY_MOUNT_LINK_CHAIN_INVALID",
  "PROVIDER_RELAY_MOUNT_NOT_REGULAR",
  "PROVIDER_RELAY_MOUNT_MISSING",
  "PROVIDER_RELAY_MOUNT_UNREADABLE",
  "PROVIDER_RELAY_MOUNT_READ_FAILED",
  "PROVIDER_RELAY_MOUNT_TOO_LARGE",
  "PROVIDER_RELAY_MOUNT_EMPTY",
  "PROVIDER_RELAY_INLINE_SECRET_FORBIDDEN",
  "PROVIDER_RELAY_TEMP_DIRECTORY_FAILED",
  "PROVIDER_RELAY_TEMP_WRITE_FAILED",
  "PROVIDER_RELAY_PORT_IN_USE",
  "PROVIDER_RELAY_LISTEN_FORBIDDEN",
  "PROVIDER_RELAY_LISTEN_FAILED",
  "PROVIDER_RELAY_CA_PEM_INVALID",
  "PROVIDER_RELAY_CERT_PEM_INVALID",
  "PROVIDER_RELAY_PRIVATE_KEY_INVALID",
  "PROVIDER_RELAY_CA_NOT_CA",
  "PROVIDER_RELAY_LEAF_IS_CA",
  "PROVIDER_RELAY_CERT_ISSUER_MISMATCH",
  "PROVIDER_RELAY_CERT_USAGE_INVALID",
  "PROVIDER_RELAY_CA_NOT_YET_VALID",
  "PROVIDER_RELAY_CA_EXPIRED",
  "PROVIDER_RELAY_CERT_NOT_YET_VALID",
  "PROVIDER_RELAY_CERT_EXPIRED",
  "PROVIDER_RELAY_KEY_CERT_MISMATCH",
  "PROVIDER_RELAY_TLS_CONTEXT_INVALID",
  "PROVIDER_RELAY_CERTIFICATE_INVALID",
  "PROVIDER_RELAY_STARTUP_REJECTED",
  "PROVIDER_RELAY_INTERNAL_ERROR",
]);
const relayVariables = new Set([
  "JUDGE0_URL",
  "PROVIDER_RELAY_APPROVAL",
  "PROVIDER_RELAY_MODE",
  "PROVIDER_RELAY_ORIGIN",
  "PROVIDER_CLIENT_KEY_FILE",
  "PROVIDER_CLIENT_CERT_FILE",
  "PROVIDER_SERVER_CA_FILE",
  "PROVIDER_SERVER_KEY_FILE",
  "PROVIDER_SERVER_CERT_FILE",
  "PROVIDER_CLIENT_CA_FILE",
  "PROVIDER_ALLOWED_CLIENT_CERT_SHA256",
]);
function safeMountRejection(value) {
  if (
    !value ||
    !["ROOT", "PARENT", "MOUNT", "TARGET_DIRECTORY", "TARGET_FILE"].includes(
      value.stage,
    ) ||
    !Number.isSafeInteger(value.uid) ||
    value.uid < 0 ||
    !Number.isSafeInteger(value.gid) ||
    value.gid < 0 ||
    typeof value.mode !== "string" ||
    !/^[0-7]{1,4}$/.test(value.mode) ||
    typeof value.rejectedBits !== "string" ||
    !/^[0-7]{1,4}$/.test(value.rejectedBits)
  )
    return undefined;
  return Object.freeze({
    stage: value.stage,
    uid: value.uid,
    gid: value.gid,
    mode: value.mode,
    rejectedBits: value.rejectedBits,
  });
}
class ProviderRelayError extends Error {
  constructor(code, variables = [], rejectedMount) {
    super(relayReasons.has(code) ? code : "PROVIDER_RELAY_INTERNAL_ERROR");
    this.variables = variables.filter((key) => relayVariables.has(key));
    this.rejectedMount = safeMountRejection(rejectedMount);
  }
}
export function providerRelayFailureDiagnostic(error) {
  return Object.freeze({
    code:
      error instanceof Error && relayReasons.has(error.message)
        ? error.message
        : "PROVIDER_RELAY_INTERNAL_ERROR",
    variables: Object.freeze(
      error instanceof ProviderRelayError ? [...error.variables] : [],
    ),
    ...(error instanceof ProviderRelayError &&
    safeMountRejection(error.rejectedMount)
      ? { rejectedMount: safeMountRejection(error.rejectedMount) }
      : {}),
  });
}
const relayFailure = (code, variable) =>
  new ProviderRelayError(code, variable ? [variable] : []);
function mountFailure(error, variable) {
  return relayFailure(
    error?.code === "ENOENT" || error?.code === "ENOTDIR"
      ? "PROVIDER_RELAY_MOUNT_MISSING"
      : error?.code === "EACCES" || error?.code === "EPERM"
        ? "PROVIDER_RELAY_MOUNT_UNREADABLE"
        : "PROVIDER_RELAY_MOUNT_READ_FAILED",
    variable,
  );
}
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
      agent.options.servername !==
        (isIP(target.hostname) ? "" : target.hostname) ||
      (agent.options.checkServerIdentity &&
        agent.options.checkServerIdentity !== checkServerIdentity))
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
    const ownedTemporary =
      file && dirname(file).startsWith(join(tmpdir(), "codecadence-provider-"));
    if (
      !file ||
      (!/^\/run\/secrets\/[a-z0-9_-]+$/.test(file) && !ownedTemporary)
    )
      throw Error("PROVIDER_RELAY_SECRET_PATH_INVALID");
    if (ownedTemporary) {
      const parent = await lstat(dirname(file));
      if (
        !parent.isDirectory() ||
        parent.mode & 0o077 ||
        (process.getuid && parent.uid !== process.getuid()) ||
        !/^(provider_client_key|provider_client_cert|provider_server_ca)$/.test(
          file.slice(dirname(file).length + 1),
        )
      )
        throw Error("PROVIDER_RELAY_SECRET_PATH_INVALID");
    }
    if (!(await lstat(file)).isFile())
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
    const material = {
      key: await pem("PROVIDER_SERVER_KEY_FILE", true),
      cert: await pem("PROVIDER_SERVER_CERT_FILE"),
      ca: await pem("PROVIDER_CLIENT_CA_FILE"),
    };
    validateRelayCertificate(material, "1.3.6.1.5.5.7.3.1");
    return {
      mode,
      upstream: "http://127.0.0.1:2359",
      allowedClients: pins,
      tls: {
        ...material,
        requestCert: true,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      },
    };
  }
  if (mode !== "egress") throw Error("PROVIDER_RELAY_MODE_INVALID");
  let origin;
  try {
    origin = new URL(env.PROVIDER_RELAY_ORIGIN);
  } catch {
    throw relayFailure(
      "PROVIDER_RELAY_ORIGIN_INVALID",
      "PROVIDER_RELAY_ORIGIN",
    );
  }
  if (
    origin.protocol !== "https:" ||
    origin.origin !== env.PROVIDER_RELAY_ORIGIN ||
    (origin.port && origin.port !== "8443") ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw relayFailure(
      "PROVIDER_RELAY_ORIGIN_INVALID",
      "PROVIDER_RELAY_ORIGIN",
    );
  const material = {
    key: await pem("PROVIDER_CLIENT_KEY_FILE", true),
    cert: await pem("PROVIDER_CLIENT_CERT_FILE"),
    ca: await pem("PROVIDER_SERVER_CA_FILE"),
  };
  validateRelayCertificate(material, "1.3.6.1.5.5.7.3.2");
  return {
    mode,
    upstream: origin.origin,
    agent: new https.Agent({
      ...material,
      servername: isIP(origin.hostname) ? "" : origin.hostname,
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
      keepAlive: true,
    }),
  };
}
function validateRelayCertificate(material, usage) {
  let ca, cert, publicKey;
  try {
    if ((String(material.ca).match(/BEGIN CERTIFICATE/g) || []).length !== 1)
      throw Error();
    ca = new X509Certificate(material.ca);
  } catch {
    throw relayFailure("PROVIDER_RELAY_CA_PEM_INVALID");
  }
  try {
    cert = new X509Certificate(material.cert);
  } catch {
    throw relayFailure("PROVIDER_RELAY_CERT_PEM_INVALID");
  }
  try {
    publicKey = createPublicKey(material.key);
  } catch {
    throw relayFailure("PROVIDER_RELAY_PRIVATE_KEY_INVALID");
  }
  if (!ca.ca) throw relayFailure("PROVIDER_RELAY_CA_NOT_CA");
  if (cert.ca) throw relayFailure("PROVIDER_RELAY_LEAF_IS_CA");
  if (!cert.verify(ca.publicKey))
    throw relayFailure("PROVIDER_RELAY_CERT_ISSUER_MISMATCH");
  if (!cert.keyUsage?.includes(usage))
    throw relayFailure("PROVIDER_RELAY_CERT_USAGE_INVALID");
  for (const [item, name] of [
    [ca, "CA"],
    [cert, "CERT"],
  ]) {
    if (Date.now() < Date.parse(item.validFrom))
      throw relayFailure(`PROVIDER_RELAY_${name}_NOT_YET_VALID`);
    if (Date.now() >= Date.parse(item.validTo))
      throw relayFailure(`PROVIDER_RELAY_${name}_EXPIRED`);
  }
  if (
    !publicKey
      .export({ type: "spki", format: "der" })
      .equals(cert.publicKey.export({ type: "spki", format: "der" }))
  )
    throw relayFailure("PROVIDER_RELAY_KEY_CERT_MISMATCH");
  try {
    createSecureContext(material);
  } catch {
    throw relayFailure("PROVIDER_RELAY_TLS_CONTEXT_INVALID");
  }
}

const managedPemNames = [
  ["PROVIDER_CLIENT_KEY_FILE", "provider_client_key"],
  ["PROVIDER_CLIENT_CERT_FILE", "provider_client_cert"],
  ["PROVIDER_SERVER_CA_FILE", "provider_server_ca"],
];
const sameFile = (a, b) =>
  ["dev", "ino", "uid", "gid", "mode", "size", "mtimeMs", "ctimeMs"].every(
    (field) => a[field] === b[field],
  );

/** Walk from pinned directory descriptors; never follow a filesystem symlink implicitly.
 * /proc/self/fd is the Linux kernel descriptor namespace, not a configurable path.
 * Only Render's three exact /etc/secrets names may use links. /run stays direct-only.
 */
async function openManagedPem(source, name, variable) {
  const root =
    source === `/etc/secrets/${name}` ? "/etc/secrets" : "/run/secrets";
  if (source !== `${root}/${name}`)
    throw relayFailure("PROVIDER_RELAY_MOUNT_PATH_INVALID", variable);
  if (
    process.platform !== "linux" ||
    process.getuid() !== 1000 ||
    process.getgid() !== 1000
  )
    throw relayFailure("PROVIDER_RELAY_MOUNT_OWNERSHIP_INVALID", variable);
  const { O_RDONLY, O_DIRECTORY, O_NOFOLLOW, O_NONBLOCK } = filesystemConstants;
  const directories = [];
  let file;
  const fail = (reason, rejectedMount) =>
    new ProviderRelayError(
      "PROVIDER_RELAY_" + reason,
      [variable],
      rejectedMount,
    );
  const permissions = (stage, info, mask) => ({
    stage,
    uid: info.uid,
    gid: info.gid,
    mode: (info.mode & 0o7777).toString(8),
    rejectedBits: (info.mode & mask).toString(8),
  });
  const trustedDirectory = async (handle, stage) => {
    const info = await handle.stat();
    if (!info.isDirectory() || info.uid !== 0 || ![0, 1000].includes(info.gid))
      throw fail("MOUNT_OWNERSHIP_INVALID");
    // Render projects its root-owned entries into a sticky/setgid 03777 mount.
    // Sticky ownership prevents UID 1000 from replacing those existing entries,
    // even on a writable volume. Every followed link/directory/file must still
    // be root-owned; no exception applies to ancestors or target directories.
    const renderStickyMount =
      root === "/etc/secrets" &&
      stage === "MOUNT" &&
      info.uid === 0 &&
      info.gid === 1000 &&
      (info.mode & 0o7777) === 0o3777;
    if (info.mode & 0o022 && !renderStickyMount)
      throw fail("MOUNT_PERMISSIONS_INVALID", permissions(stage, info, 0o022));
  };
  try {
    let parent = await open("/", O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
    directories.push(parent);
    await trustedDirectory(parent, "ROOT");
    for (const component of root.slice(1).split("/")) {
      parent = await open(
        `/proc/self/fd/${parent.fd}/${component}`,
        O_RDONLY | O_DIRECTORY | O_NOFOLLOW,
      );
      directories.push(parent);
      await trustedDirectory(
        parent,
        component === "secrets" ? "MOUNT" : "PARENT",
      );
    }
    const mount = parent;
    let parts = [name],
      hops = 0;
    while (parts.length) {
      const component = parts.shift();
      const path = `/proc/self/fd/${parent.fd}/${component}`;
      const info = await lstat(path);
      if (info.isSymbolicLink()) {
        if (root !== "/etc/secrets") throw fail("MOUNT_SYMLINK");
        if (info.uid !== 0 || ![0, 1000].includes(info.gid))
          throw fail("MOUNT_OWNERSHIP_INVALID");
        if (++hops > 8) throw fail("MOUNT_LINK_CHAIN_INVALID");
        const target = await readlink(path);
        if (!sameFile(info, await lstat(path))) throw fail("MOUNT_CHANGED");
        // Absolute links must stay within the approved mount. Relative links may
        // use timestamp names (including '..data'), but never '.' or '..'.
        if (target.startsWith("/") && !target.startsWith(root + "/"))
          throw fail("MOUNT_BOUNDARY_INVALID");
        const next = (
          target.startsWith("/") ? target.slice(root.length + 1) : target
        ).split("/");
        if (
          next.some(
            (part) =>
              !/^[A-Za-z0-9._-]{1,128}$/.test(part) ||
              part === "." ||
              part === "..",
          )
        )
          throw fail("MOUNT_LINK_CHAIN_INVALID");
        parts = [...next, ...parts];
        if (parts.length > 8) throw fail("MOUNT_LINK_CHAIN_INVALID");
        if (target.startsWith("/")) parent = mount;
        continue;
      }
      if (parts.length) {
        const child = await open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
        directories.push(child);
        await trustedDirectory(child, "TARGET_DIRECTORY");
        if (!sameFile(info, await child.stat())) throw fail("MOUNT_CHANGED");
        parent = child;
        continue;
      }
      if (component !== name) throw fail("MOUNT_BOUNDARY_INVALID");
      if (!info.isFile()) throw fail("MOUNT_NOT_REGULAR");
      file = await open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
      const actual = await file.stat();
      if (!sameFile(info, actual)) throw fail("MOUNT_CHANGED");
      if (!actual.isFile() || actual.nlink !== 1)
        throw fail("MOUNT_NOT_REGULAR");
      if (
        !(root === "/etc/secrets"
          ? actual.uid === 0
          : [0, 1000].includes(actual.uid)) ||
        ![0, 1000].includes(actual.gid)
      )
        throw fail("MOUNT_OWNERSHIP_INVALID");
      if (actual.mode & 0o7027)
        throw fail(
          "MOUNT_PERMISSIONS_INVALID",
          permissions("TARGET_FILE", actual, 0o7027),
        );
      return { file, info: actual };
    }
    throw fail("MOUNT_LINK_CHAIN_INVALID");
  } catch (error) {
    await file?.close();
    if (error instanceof ProviderRelayError) throw error;
    if (error?.code === "ELOOP") throw fail("MOUNT_LINK_CHAIN_INVALID");
    throw mountFailure(error, variable);
  } finally {
    for (const handle of directories.reverse()) await handle.close();
  }
}

async function readManagedPem(source, name, variable) {
  const { file, info } = await openManagedPem(source, name, variable);
  try {
    if (info.size > 65536)
      throw relayFailure("PROVIDER_RELAY_MOUNT_TOO_LARGE", variable);
    if (info.size === 0)
      throw relayFailure("PROVIDER_RELAY_MOUNT_EMPTY", variable);
    const buffer = Buffer.alloc(65537);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(
        buffer,
        length,
        buffer.length - length,
        length,
      );
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > 65536)
      throw relayFailure("PROVIDER_RELAY_MOUNT_TOO_LARGE", variable);
    if (length !== info.size || !sameFile(info, await file.stat()))
      throw relayFailure("PROVIDER_RELAY_MOUNT_CHANGED", variable);
    return {
      bytes: buffer.subarray(0, length),
      verify: async () => {
        const current = await openManagedPem(source, name, variable);
        try {
          if (!sameFile(info, current.info))
            throw relayFailure("PROVIDER_RELAY_MOUNT_CHANGED", variable);
        } finally {
          await current.file.close();
        }
      },
    };
  } finally {
    await file.close();
  }
}

/** Shared strict preparation: filesystem and TLS validation only; no listener or network. */
async function prepareManagedProviderRelay(env) {
  if (env.JUDGE0_URL !== CANONICAL_PROVIDER_URL)
    throw relayFailure(
      "PROVIDER_RELAY_CANONICAL_ENDPOINT_REQUIRED",
      "JUDGE0_URL",
    );
  if (env.PROVIDER_RELAY_MODE !== "egress")
    throw relayFailure("PROVIDER_RELAY_MODE_INVALID", "PROVIDER_RELAY_MODE");
  if (env.PROVIDER_RELAY_APPROVAL !== "APPROVED_PRIVATE_TRANSPORT")
    throw relayFailure(
      "PROVIDER_RELAY_NOT_APPROVED",
      "PROVIDER_RELAY_APPROVAL",
    );
  const config = { ...env },
    copies = [],
    verifications = [];
  let directory;
  try {
    directory = await mkdtemp(join(tmpdir(), "codecadence-provider-"));
  } catch {
    throw relayFailure("PROVIDER_RELAY_TEMP_DIRECTORY_FAILED");
  }
  let configuration;
  const cleanup = async () => {
    for (const file of copies) await unlink(file);
    await rmdir(directory);
  };
  try {
    for (const [key, name] of managedPemNames) {
      const source = env[key];
      const inline = env[key.replace(/_FILE$/, "_PEM")];
      if (inline)
        throw relayFailure(
          source
            ? "PROVIDER_RELAY_SECRET_SOURCE_CONFLICT"
            : "PROVIDER_RELAY_INLINE_SECRET_FORBIDDEN",
          key,
        );
      if (!source) throw relayFailure("PROVIDER_RELAY_MOUNT_REQUIRED", key);
      if (
        source !== `/etc/secrets/${name}` &&
        source !== `/run/secrets/${name}`
      )
        throw relayFailure("PROVIDER_RELAY_MOUNT_PATH_INVALID", key);
      const { bytes, verify } = await readManagedPem(source, name, key);
      verifications.push(verify);
      const target = join(directory, name);
      try {
        await writeFile(target, bytes, {
          mode: 0o600,
          flag: "wx",
        });
      } catch {
        throw relayFailure("PROVIDER_RELAY_TEMP_WRITE_FAILED", key);
      }
      copies.push(target);
      config[key] = target;
    }
    for (const verify of verifications) await verify();
    configuration = await relayConfiguration(config);
    return { configuration, cleanup };
  } catch (error) {
    configuration?.agent?.destroy();
    await cleanup();
    const detail = providerRelayFailureDiagnostic(error);
    throw new ProviderRelayError(
      detail.code,
      detail.variables,
      detail.rejectedMount,
    );
  }
}

/** Observation only: a resolved path is never used to authorize or read a PEM. */
async function managedTargetMetadata(source) {
  try {
    const location = await realpath(source);
    // Keep logs bounded and single-line. Never serialize an arbitrary exception
    // or a link's unvalidated raw contents, including control characters.
    if (!/^\/[A-Za-z0-9._/-]{1,511}$/.test(location))
      return { metadataAvailable: false, reason: "TARGET_LOCATION_REDACTED" };
    const info = await lstat(location);
    const target = {
      location,
      kind: info.isFile()
        ? "regular"
        : info.isDirectory()
          ? "directory"
          : info.isSymbolicLink()
            ? "symlink"
            : "other",
      uid: info.uid,
      gid: info.gid,
      mode: (info.mode & 0o7777).toString(8),
    };
    try {
      await access(location, filesystemConstants.R_OK);
      target.readable = true;
    } catch {
      target.readable = false;
    }
    return target;
  } catch (error) {
    return {
      metadataAvailable: false,
      reason:
        error?.code === "ENOENT" || error?.code === "ENOTDIR"
          ? "TARGET_MISSING"
          : error?.code === "EACCES" || error?.code === "EPERM"
            ? "TARGET_UNREADABLE"
            : error?.code === "ELOOP"
              ? "TARGET_LINK_CYCLE"
              : "TARGET_METADATA_UNAVAILABLE",
    };
  }
}

/** Read-only metadata is projected explicitly. Never serialize env, PEMs or exceptions. */
async function managedMountMetadata(env) {
  const files = [];
  for (const variable of [
    "PROVIDER_CLIENT_KEY_FILE",
    "PROVIDER_CLIENT_CERT_FILE",
    "PROVIDER_SERVER_CA_FILE",
  ]) {
    const source = env[variable];
    const entry = {
      variable,
      configured: Boolean(source),
      pathAllowed:
        typeof source === "string" &&
        /^\/(?:etc|run)\/secrets\/[a-z0-9_-]+$/.test(source),
    };
    if (entry.pathAllowed) {
      try {
        const info = await lstat(source);
        Object.assign(entry, {
          exists: true,
          kind: info.isSymbolicLink()
            ? "symlink"
            : info.isFile()
              ? "regular"
              : info.isDirectory()
                ? "directory"
                : "other",
          uid: info.uid,
          gid: info.gid,
          mode: (info.mode & 0o7777).toString(8),
          bytes: info.size,
        });
        try {
          await access(source, filesystemConstants.R_OK);
          entry.readable = true;
        } catch {
          entry.readable = false;
        }
        if (info.isSymbolicLink())
          entry.resolvedTarget = await managedTargetMetadata(source);
      } catch (error) {
        Object.assign(entry, {
          exists:
            error?.code === "ENOENT" || error?.code === "ENOTDIR"
              ? false
              : null,
          metadataAvailable: false,
        });
      }
    }
    files.push(entry);
  }
  return files;
}

/** Once per disabled launcher invocation; intentionally cannot bind a relay or contact a service. */
export async function diagnoseManagedProviderRelay(env) {
  const base = {
    type: "CODECADENCE_PROVIDER_TRANSPORT_DIAGNOSTIC",
    uid: process.getuid?.() ?? null,
    gid: process.getgid?.() ?? null,
  };
  let timer;
  const operation = (async () => {
    const files = await managedMountMetadata(env);
    let prepared,
      rejectedMount,
      reason = "PROVIDER_RELAY_VALIDATION_PASSED",
      variables = [];
    try {
      prepared = await prepareManagedProviderRelay(env);
    } catch (error) {
      const detail = providerRelayFailureDiagnostic(error);
      reason = detail.code;
      variables = detail.variables;
      rejectedMount = detail.rejectedMount;
    } finally {
      if (prepared) {
        prepared.configuration.agent.destroy();
        try {
          await prepared.cleanup();
        } catch {
          reason = "PROVIDER_RELAY_DIAGNOSTIC_CLEANUP_FAILED";
          variables = [];
        }
      }
    }
    return {
      ...base,
      reason,
      variables,
      files,
      ...(rejectedMount ? { rejectedMount } : {}),
    };
  })();
  try {
    return await Promise.race([
      operation,
      new Promise((resolve) => {
        timer = setTimeout(
          () =>
            resolve({
              ...base,
              reason: "PROVIDER_RELAY_DIAGNOSTIC_TIMEOUT",
              variables: [],
              files: [],
            }),
          5000,
        );
      }),
    ]);
  } catch {
    return {
      ...base,
      reason: "PROVIDER_RELAY_INTERNAL_ERROR",
      variables: [],
      files: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Render mounts are read only; copy only the three named PEM files to owned 0700/0600 storage. */
export async function startManagedProviderRelay(env) {
  const { configuration, cleanup } = await prepareManagedProviderRelay(env);
  let server, closing;
  try {
    server = createProviderRelay(configuration);
    await new Promise((ok, no) => {
      const bindError = (error) =>
        no(
          relayFailure(
            error.code === "EADDRINUSE"
              ? "PROVIDER_RELAY_PORT_IN_USE"
              : error.code === "EACCES"
                ? "PROVIDER_RELAY_LISTEN_FORBIDDEN"
                : "PROVIDER_RELAY_LISTEN_FAILED",
          ),
        );
      server.once("error", bindError);
      server.listen(2359, "127.0.0.1", () => {
        server.removeListener("error", bindError);
        ok();
      });
    });
    return {
      server,
      close: () =>
        (closing ??= (async () => {
          configuration.agent.destroy();
          server.closeAllConnections();
          await new Promise((ok) => server.close(ok));
          await cleanup();
        })()),
    };
  } catch (error) {
    configuration?.agent?.destroy();
    if (server?.listening) await new Promise((ok) => server.close(ok));
    await cleanup();
    const detail = providerRelayFailureDiagnostic(error);
    throw new ProviderRelayError(
      detail.code,
      detail.variables,
      detail.rejectedMount,
    );
  }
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
        : 2359;
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw Error("PROVIDER_RELAY_PORT_INVALID");
    server.on("error", () => {
      console.error("Provider relay failed; transport closed.");
      process.exitCode = 1;
    });
    server.listen(
      port,
      configuration.mode === "ingress" ? "0.0.0.0" : "127.0.0.1",
    );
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
