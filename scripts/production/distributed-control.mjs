// Authenticated close/read only. No open, AWS start, forced stop or SQL repair.
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
const genuineProofs = new WeakSet();
const trustedFetch = globalThis.fetch,
  trustedClock = Date.now;
const freeze = (value) => {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
};
export const isDistributedProof = (proof) =>
  Boolean(proof && genuineProofs.has(proof));
const sign = (key, role, method, action, time, nonce, body) => {
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("CONTROL_KEY_INVALID");
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update(
      JSON.stringify([
        "CC_EXECUTION_CONTROL_V1",
        role,
        method,
        action,
        time,
        nonce,
        body,
      ]),
    )
    .digest("hex");
};
// Shared existing MAC format for the separately authenticated smoke operator CLI.
export const controlMac = sign;
export function validateControlConfig(config) {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw Error("CONTROL_TLS_VERIFICATION_REQUIRED");
  if (
    !config ||
    !/^\w[\w.-]{1,127}$/.test(config.releaseId ?? "") ||
    !/^[a-f0-9-]{36}$/i.test(config.epoch ?? "") ||
    Object.keys(config.resources ?? {})
      .sort()
      .join(",") !== "postgres,provider,redis"
  )
    throw Error("CONTROL_PINS_REQUIRED");
  if (
    Object.values(config.resources).some(
      (value) => typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value),
    )
  )
    throw Error("CONTROL_PINS_REQUIRED");
  if (
    !Array.isArray(config.peers) ||
    config.peers.length !== 3 ||
    new Set(config.peers.map((p) => p.role)).size !== 3 ||
    new Set(config.peers.map((p) => p.key)).size !== 3
  )
    throw Error("CONTROL_ROLES_REQUIRED");
  for (const peer of config.peers) {
    const u = new URL(peer.url);
    if (
      !["API", "RUN_WORKER", "SUBMISSION_WORKER"].includes(peer.role) ||
      !peer.launchId ||
      !/^[a-f0-9]{64}$/.test(peer.key) ||
      u.username ||
      u.password ||
      u.search ||
      u.hash
    )
      throw Error("CONTROL_PEER_INVALID");
    if (
      peer.role === "API"
        ? u.protocol !== "https:" ||
          u.pathname !== "/api/v1/internal/execution-control"
        : u.protocol !== "http:" ||
          u.hostname !== "127.0.0.1" ||
          u.port !== (peer.role === "RUN_WORKER" ? "3361" : "3362") ||
          u.pathname !== "/internal/execution-control"
    )
      throw Error("CONTROL_TRANSPORT_INVALID");
  }
  return config;
}
export async function observeDistributed(
  config,
  close = false,
  fetcher = trustedFetch,
  now = trustedClock,
) {
  validateControlConfig(config);
  async function request(peer, action) {
    const time = String(now()),
      nonce = randomUUID(),
      body = JSON.stringify({ epoch: config.epoch }),
      method = action === "close" ? "POST" : "GET";
    const headers = {
      "x-cc-time": time,
      "x-cc-nonce": nonce,
      "x-cc-signature": sign(
        peer.key,
        peer.role,
        method,
        action,
        time,
        nonce,
        body,
      ),
      "content-type": "application/json",
      ...(method === "GET" ? { "x-cc-body": body } : {}),
    };
    const response = await fetcher(peer.url + "/" + action, {
      method,
      headers,
      ...(method === "POST" ? { body } : {}),
      signal: AbortSignal.timeout(6000),
      redirect: "error",
    });
    if (!response.ok) throw Error("CONTROL_PEER_UNAVAILABLE");
    const text = await response.text();
    if (text.length > 32768) throw Error("CONTROL_RESPONSE_TOO_LARGE");
    const envelope = JSON.parse(text);
    if (
      typeof envelope.payload !== "string" ||
      !/^[a-f0-9]{64}$/.test(envelope.signature ?? "")
    )
      throw Error("CONTROL_RESPONSE_INVALID");
    const signature = sign(
      peer.key,
      peer.role,
      "RESPONSE",
      action,
      time,
      nonce,
      envelope.payload,
    );
    if (
      !timingSafeEqual(
        Buffer.from(signature, "hex"),
        Buffer.from(envelope.signature, "hex"),
      )
    )
      throw Error("CONTROL_RESPONSE_UNAUTHENTICATED");
    const result = JSON.parse(envelope.payload);
    if (
      result.version !== 1 ||
      result.profile !== "PROTECTED_PRODUCTION" ||
      result.role !== peer.role ||
      result.launchId !== peer.launchId ||
      result.releaseId !== config.releaseId ||
      result.epoch !== config.epoch ||
      result.nonce !== nonce ||
      !Number.isFinite(result.at) ||
      result.at > now() ||
      now() - result.at > 15000 ||
      Object.keys(result.resources ?? {})
        .sort()
        .join(",") !== "postgres,provider,redis" ||
      Object.keys(config.resources).some(
        (k) => result.resources[k] !== config.resources[k],
      )
    )
      throw Error("CONTROL_IDENTITY_OR_FRESHNESS_MISMATCH");
    return result;
  }
  if (close)
    await request(
      config.peers.find((p) => p.role === "API"),
      "close",
    );
  const rows = await Promise.all(config.peers.map((p) => request(p, "status")));
  const zero = (value) => Number.isSafeInteger(value) && value === 0;
  const api = rows.find((p) => p.role === "API");
  if (
    rows.some(
      (row) =>
        row.control?.state !== "CLOSED" ||
        row.admission?.run !== false ||
        row.admission?.submit !== false ||
        String(row.control.closureVersion) !==
          String(api.control.closureVersion),
    )
  )
    throw Error("DISTRIBUTED_ADMISSION_NOT_CLOSED");
  const settled = rows.every((row) => zero(row.control.unsettled));
  const zeroOutstanding =
    settled &&
    rows.every(
      (row) =>
        row.processingReady === true &&
        row.counts &&
        Object.keys(row.counts).length === 7 &&
        Object.values(row.counts).every(zero) &&
        row.queueCounts &&
        Object.keys(row.queueCounts).length === 12 &&
        Object.values(row.queueCounts).every(zero),
    );
  const proof = freeze({
    id: config.epoch,
    closed: true,
    readiness: {
      profile: api.profile,
      role: "API",
      launchId: api.launchId,
      releaseId: api.releaseId,
      cutoverEpoch: api.epoch,
      resources: api.resources,
      permissions: api.permissions,
      admission: api.admission,
    },
    drain: { zeroOutstanding },
    distributed: {
      version: 1,
      settled,
      closureVersion: String(api.control.closureVersion),
      at: now(),
      peers: rows.map((r) => ({
        role: r.role,
        launchId: r.launchId,
        at: r.at,
      })),
    },
  });
  if (fetcher === trustedFetch && now === trustedClock)
    genuineProofs.add(proof);
  return proof;
}
export async function repeatedDistributedDrain(
  config,
  {
    provider,
    validateProvider,
    timeoutMs = 120000,
    fetcher = trustedFetch,
    now = trustedClock,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  },
) {
  const start = now();
  await observeDistributed(config, true, fetcher, now);
  let consecutive = 0,
    previousProvider;
  while (now() - start < timeoutMs) {
    const app = await observeDistributed(config, false, fetcher, now),
      p = await provider();
    // Production caller MUST supply the existing resource/freshness validator.
    if (typeof validateProvider !== "function")
      throw Error("PROVIDER_VALIDATOR_REQUIRED");
    validateProvider(p, previousProvider);
    previousProvider = p;
    const empty =
      app.drain.zeroOutstanding &&
      [
        "providerOutstanding",
        "queued",
        "active",
        "unresolvedBenchmarkAttempts",
      ].every((k) => Number.isSafeInteger(p[k]) && p[k] === 0);
    consecutive = empty ? consecutive + 1 : 0;
    if (consecutive === 2) {
      const final = await observeDistributed(config, false, fetcher, now);
      const at = typeof p.at === "string" ? Date.parse(p.at) : p.at;
      if (
        !final.drain.zeroOutstanding ||
        !Number.isFinite(at) ||
        now() - at < 0 ||
        now() - at > 15000
      )
        throw Error("FINAL_DRAIN_UNVERIFIED");
      return final;
    }
    await sleep(1000);
  }
  throw Error("DISTRIBUTED_DRAIN_TIMEOUT");
}
