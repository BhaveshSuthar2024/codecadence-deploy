// Operator-invoked only. Importing this module performs no I/O or network calls.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { controlMac, validateControlConfig } from "./distributed-control.mjs";

export async function requestSmokeActivation(
  config,
  record,
  fetcher = globalThis.fetch,
) {
  validateControlConfig(config);
  const commandId = randomUUID();
  const readiness = await Promise.all(
    config.peers.map(async (peer) => {
      const time = String(Date.now()),
        body = JSON.stringify({ epoch: config.epoch });
      const response = await fetcher(peer.url + "/status", {
        headers: {
          "x-cc-time": time,
          "x-cc-nonce": commandId,
          "x-cc-signature": controlMac(
            peer.key,
            peer.role,
            "GET",
            "status",
            time,
            commandId,
            body,
          ),
          "x-cc-body": body,
        },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      const text = await response.text();
      if (text.length > 32768) throw Error("SMOKE_RESPONSE_SIZE");
      const wire = JSON.parse(text);
      await record(peer.role, {
        capturedAt: new Date().toISOString(),
        role: peer.role,
        time,
        nonce: commandId,
        httpStatus: response.status,
        ...wire,
      });
      if (!response.ok || !/^[a-f0-9]{64}$/.test(wire.signature ?? ""))
        throw Error("SMOKE_READINESS_REJECTED");
      const signature = controlMac(
        peer.key,
        peer.role,
        "RESPONSE",
        "status",
        time,
        commandId,
        wire.payload,
      );
      if (
        !timingSafeEqual(
          Buffer.from(signature, "hex"),
          Buffer.from(wire.signature, "hex"),
        )
      )
        throw Error("SMOKE_SIGNATURE_REJECTED");
      const row = JSON.parse(wire.payload),
        now = Date.now();
      if (
        row.role !== peer.role ||
        row.launchId !== peer.launchId ||
        row.releaseId !== config.releaseId ||
        row.epoch !== config.epoch ||
        row.sourceDigest !== config.sourceDigest ||
        JSON.stringify(Object.entries(row.resources).sort()) !==
          JSON.stringify(Object.entries(config.resources).sort()) ||
        row.nonce !== commandId ||
        !Number.isSafeInteger(row.at) ||
        now - row.at < 0 ||
        now - row.at > 15000 ||
        row.control?.state !== "CLOSED" ||
        row.control.unsettled !== 0 ||
        !row.processingReady ||
        row.admission?.run !== false ||
        row.admission?.submit !== false
      )
        throw Error("SMOKE_IDENTITY_OR_READINESS_REJECTED");
      return { role: peer.role, time, nonce: commandId, ...wire };
    }),
  );
  const expiresAt = Math.min(
    Date.now() + 15000,
    ...readiness.map((w) => Date.parse(JSON.parse(w.payload).validUntil) - 250),
  );
  if (!Number.isSafeInteger(expiresAt) || expiresAt - Date.now() < 8000)
    throw Error("SMOKE_LEASE_TOO_SHORT");
  const api = config.peers.find((p) => p.role === "API"),
    time = String(Date.now());
  const request = {
    epoch: config.epoch,
    releaseId: config.releaseId,
    launchId: api.launchId,
    resources: config.resources,
    commandId,
    expiresAt,
    readiness,
  };
  const body = JSON.stringify(request);
  await record("activation-intent", { at: new Date().toISOString(), request });
  // Write once. A timeout/ambiguous response is never retried.
  try {
    const response = await fetcher(api.url + "/activate", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-cc-time": time,
        "x-cc-nonce": commandId,
        "x-cc-signature": controlMac(
          api.key,
          "API",
          "POST",
          "activate",
          time,
          commandId,
          body,
        ),
      },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    const text = await response.text();
    if (text.length > 32768) throw Error("SMOKE_RESPONSE_SIZE");
    const wire = JSON.parse(text);
    await record("activation-response", {
      at: new Date().toISOString(),
      httpStatus: response.status,
      ...wire,
    });
    if (!response.ok || !/^[a-f0-9]{64}$/.test(wire.signature ?? ""))
      throw Error("SMOKE_ACTIVATION_NOT_CONFIRMED");
    const expected = controlMac(
      api.key,
      "API",
      "RESPONSE",
      "activate",
      time,
      commandId,
      wire.payload,
    );
    if (
      !timingSafeEqual(
        Buffer.from(expected, "hex"),
        Buffer.from(wire.signature, "hex"),
      )
    )
      throw Error("SMOKE_ACTIVATION_NOT_CONFIRMED");
    const result = JSON.parse(wire.payload);
    if (result.activationId !== commandId || result.expiresAt !== expiresAt)
      throw Error("SMOKE_ACTIVATION_NOT_CONFIRMED");
    return { confirmed: true, expiresAt };
  } catch {
    // Restriction is safe to request once; never repeat activation or judging.
    // A partition can still make closure unconfirmed; server/SQL expiry remains.
    const closeTime = String(Date.now()),
      nonce = randomUUID(),
      closeBody = JSON.stringify({ epoch: config.epoch });
    try {
      const response = await fetcher(api.url + "/close", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-cc-time": closeTime,
          "x-cc-nonce": nonce,
          "x-cc-signature": controlMac(
            api.key,
            "API",
            "POST",
            "close",
            closeTime,
            nonce,
            closeBody,
          ),
        },
        body: closeBody,
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      const text = await response.text();
      if (text.length > 32768) throw Error();
      const wire = JSON.parse(text);
      const expected = controlMac(
        api.key,
        "API",
        "RESPONSE",
        "close",
        closeTime,
        nonce,
        wire.payload,
      );
      const verified =
        response.ok &&
        /^[a-f0-9]{64}$/.test(wire.signature ?? "") &&
        timingSafeEqual(
          Buffer.from(expected, "hex"),
          Buffer.from(wire.signature, "hex"),
        ) &&
        JSON.parse(wire.payload).control?.state === "CLOSED";
      await record("activation-failure-close", {
        at: new Date().toISOString(),
        time: closeTime,
        nonce,
        httpStatus: response.status,
        ...wire,
        closedVerified: verified,
      });
    } catch {
      await record("activation-failure-close-unconfirmed", {
        at: new Date().toISOString(),
        closedVerified: false,
      });
    }
    throw Error("SMOKE_ACTIVATION_NOT_CONFIRMED");
  }
}
export async function main(args = process.argv.slice(2)) {
  if (args.length !== 3 || args[2] !== "--approve-one-run-one-submit")
    throw Error("SMOKE_EXPLICIT_APPROVAL_REQUIRED");
  const [configFile, evidenceDirectory] = args;
  if (!path.isAbsolute(configFile) || !path.isAbsolute(evidenceDirectory))
    throw Error("SMOKE_PRIVATE_PATHS_REQUIRED");
  await fs.mkdir(evidenceDirectory, { mode: 0o700 }); // Existing directory/intent blocks blind reruns.
  const config = JSON.parse(await fs.readFile(configFile, "utf8"));
  const record = (name, value) =>
    fs.writeFile(
      path.join(evidenceDirectory, name + ".private.json"),
      JSON.stringify(value),
      { flag: "wx", mode: 0o600 },
    );
  try {
    const result = await requestSmokeActivation(config, record);
    await record("result", result);
    console.log(JSON.stringify(result));
  } catch {
    await record("failure", {
      at: new Date().toISOString(),
      code: "SMOKE_NOT_CONFIRMED_CLOSE_AND_INSPECT",
    });
    throw Error("SMOKE_NOT_CONFIRMED_CLOSE_AND_INSPECT");
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  main().catch(() => {
    console.error("SMOKE_NOT_CONFIRMED_CLOSE_AND_INSPECT");
    process.exitCode = 1;
  });
