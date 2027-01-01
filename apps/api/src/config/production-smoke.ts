import { timingSafeEqual } from 'node:crypto';
import { open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, basename, relative, sep } from 'node:path';
import type { DataSource } from 'typeorm';
import {
  createRuntimeConfiguration,
  freezeRuntimeValue,
  type RuntimeConfiguration,
} from './runtime-configuration.js';
import type { RuntimeManifest } from './runtime-contracts.js';
import { controlQuery, controlSignature } from './distributed-admission.js';
import {
  canonicalRuntimeJson,
  runtimeDigest,
  validateRuntimeManifest,
} from './runtime-manifest.js';

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const grants = new WeakMap<
  object,
  {
    snapshot: RuntimeConfiguration;
    database: DataSource;
    until: number;
    monotonic: number;
    id: string;
  }
>();
export interface SmokePolicy {
  version: 1;
  accountId: string;
  notAfter: number;
  actions: ['RUN', 'SUBMIT'];
  peers: { role: string; launchId: string; key: string }[];
}
export interface SmokeActivationRequest {
  epoch: string;
  releaseId: string;
  launchId: string;
  resources: RuntimeConfiguration['resources'];
  commandId: string;
  expiresAt: number;
  readiness: {
    role: string;
    time: string;
    nonce: string;
    payload: string;
    signature: string;
  }[];
}
/** Pure extension of a freshly issued CLOSED declaration. Never creates an epoch,
 * grants capabilities, changes credentials or opens admission. Live callers must
 * supply the existing issuer's real receipt and identity-verified schema evidence.
 */
export function prepareSmokeHandoff(input: {
  apiEnvironment: Record<string, unknown>;
  manifest: RuntimeManifest;
  control: {
    releaseId: string;
    epoch: string;
    resources: RuntimeConfiguration['resources'];
    peers: SmokePolicy['peers'];
  };
  approval: { accountId: string; releaseId: string; epoch: string };
  receipt: {
    at: string;
    sessionId: string;
    epoch: string;
    releaseId: string;
    sourceDigest: string;
    publicAdmission: boolean;
  };
  session: {
    id: string;
    startedAt: string;
    testingCutoffAt: string;
    deadlineAt: string;
  };
  schema: {
    at: string;
    resourceId: string;
    controlDefinitionsDigest: string;
    schemaDigest: string;
    controlVersion: number;
    readOnly: boolean;
  };
}) {
  const now = Date.now(),
    { receipt, session, schema, manifest, control, approval } = input;
  if (
    receipt.publicAdmission !== false ||
    !uuid.test(session.id) ||
    receipt.sessionId !== session.id ||
    [session.startedAt, session.testingCutoffAt, session.deadlineAt].some(
      (at) => !Number.isFinite(Date.parse(at)),
    ) ||
    now < Date.parse(session.startedAt) ||
    Date.parse(session.deadlineAt) - Date.parse(session.startedAt) >
      30 * 60000 ||
    !Number.isFinite(Date.parse(session.testingCutoffAt)) ||
    Date.parse(session.testingCutoffAt) >
      Date.parse(session.startedAt) + 20 * 60000 ||
    Date.parse(session.testingCutoffAt) <= now ||
    receipt.epoch !== manifest.cutover.epoch ||
    Date.parse(session.deadlineAt) < Date.parse(session.testingCutoffAt) ||
    receipt.releaseId !== manifest.releaseId ||
    receipt.sourceDigest !== manifest.sourceDigest ||
    control.releaseId !== receipt.releaseId ||
    control.epoch !== receipt.epoch ||
    canonicalRuntimeJson(control.resources) !==
      canonicalRuntimeJson(manifest.resources) ||
    approval.releaseId !== receipt.releaseId ||
    approval.epoch !== receipt.epoch ||
    schema.controlVersion !== 2 ||
    schema.readOnly !== true ||
    schema.resourceId !== manifest.resources.postgres ||
    schema.controlDefinitionsDigest !==
      manifest.verification?.controlDefinitionsDigest ||
    !/^[a-f0-9]{64}$/.test(schema.schemaDigest) ||
    [receipt.at, schema.at].some(
      (at) =>
        !Number.isFinite(Date.parse(at)) ||
        now - Date.parse(at) < 0 ||
        now - Date.parse(at) > 60000,
    )
  )
    throw new Error('SMOKE_HANDOFF_FRESH_BINDINGS_REQUIRED');
  const apiEnvironment: Record<string, unknown> = {
    ...input.apiEnvironment,
    EXECUTION_SMOKE_POLICY_FILE: '/etc/secrets/smoke-policy.json',
    RUN_CODE_ADMISSION_ENABLED: 'true',
    SUBMISSION_ADMISSION_ENABLED: 'true',
  };
  const snapshot = createRuntimeConfiguration(apiEnvironment, 'API');
  const policy: SmokePolicy = {
    version: 1,
    accountId: approval.accountId,
    notAfter: Date.parse(session.testingCutoffAt),
    actions: ['RUN', 'SUBMIT'],
    peers: control.peers.map(({ role, launchId, key }) => ({
      role,
      launchId,
      key,
    })),
  };
  validateSmokePolicy(policy, snapshot, runtimeDigest(policy));
  if (
    policy.peers.find((p) => p.role === 'API')?.key !==
    apiEnvironment.EXECUTION_CONTROL_KEY
  )
    throw new Error('SMOKE_POLICY_KEY_MISMATCH');
  const candidate = {
    ...manifest,
    operatorSmokePolicySha256: runtimeDigest(policy),
    operatorSmokeSchemaSha256: schema.schemaDigest,
    permissions: [
      ...new Set([
        ...manifest.permissions,
        'RUN_ADMIT',
        'SUBMIT_ADMIT',
      ] as const),
    ],
  };
  const checked = validateRuntimeManifest(
    candidate,
    snapshot,
    manifest.migrations,
  );
  return {
    apiEnvironment,
    manifest: checked,
    policy,
    control: { ...control, sourceDigest: manifest.sourceDigest },
  };
}
export async function readSmokePolicy(file: string): Promise<unknown> {
  const target = await realpath(file),
    part = relative(dirname(file), target).split(sep);
  if (
    basename(target) !== basename(file) ||
    part.some((p) => p === '..') ||
    part.length > 2 ||
    (part.length === 2 && !/^\.\.\d{4}_\d{2}_\d{2}_/.test(part[0]))
  )
    throw new Error('SMOKE_POLICY_MOUNT_REJECTED');
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.size > 65536 ||
      stat.size < 1 ||
      stat.mode & 0o027 ||
      (process.getuid && ![0, process.getuid()].includes(stat.uid))
    )
      throw new Error('SMOKE_POLICY_MOUNT_REJECTED');
    const value = JSON.parse(await handle.readFile('utf8'));
    const after = await handle.stat();
    if (
      target !== (await realpath(file)) ||
      stat.ino !== after.ino ||
      stat.dev !== after.dev ||
      stat.size !== after.size ||
      stat.mtimeMs !== after.mtimeMs
    )
      throw new Error('SMOKE_POLICY_MOUNT_CHANGED');
    return value;
  } finally {
    await handle.close();
  }
}
export async function productionSmokeSchema(
  database: Pick<DataSource, 'query'>,
): Promise<unknown> {
  return database.query(`SELECT t.relname AS table_name,'TABLE' AS kind,t.relname AS name,
    r.rolname||':'||t.relpersistence::text AS definition
    FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_roles r ON r.oid=t.relowner
    WHERE n.nspname='cc_execution_control' AND t.relkind='r'
    UNION ALL SELECT t.relname,'CONSTRAINT',c.conname,pg_get_constraintdef(c.oid)
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='cc_execution_control'
    UNION ALL SELECT t.relname,'COLUMN',a.attname,format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text
    FROM pg_attribute a JOIN pg_class t ON t.oid=a.attrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='cc_execution_control' AND t.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY table_name,kind,name`);
}
export function validateSmokePolicy(
  value: unknown,
  snapshot: RuntimeConfiguration,
  digest: string,
  purpose: 'ACTIVATION' | 'RECOVERY' = 'ACTIVATION',
): SmokePolicy {
  const p = value as SmokePolicy;
  if (
    !p ||
    runtimeDigest(p) !== digest ||
    p.version !== 1 ||
    !uuid.test(p.accountId) ||
    !Number.isSafeInteger(p.notAfter) ||
    p.notAfter <= 0 ||
    (purpose === 'ACTIVATION' && p.notAfter <= Date.now()) ||
    p.notAfter > Date.now() + 30 * 60000 ||
    canonicalRuntimeJson(p.actions) !== '["RUN","SUBMIT"]' ||
    !Array.isArray(p.peers) ||
    p.peers.length !== 3 ||
    new Set(p.peers.map((r) => r.role)).size !== 3 ||
    new Set(p.peers.map((r) => r.key)).size !== 3 ||
    !['API', 'RUN_WORKER', 'SUBMISSION_WORKER'].every((role) =>
      p.peers.some((r) => r.role === role),
    ) ||
    p.peers.some(
      (r) => !uuid.test(r.launchId) || !/^[a-f0-9]{64}$/.test(r.key),
    ) ||
    p.peers.find((r) => r.role === 'API')?.launchId !== snapshot.launchId
  )
    throw new Error('SMOKE_POLICY_REJECTED');
  return freezeRuntimeValue(p);
}
/** Signed peer receipts are validated offline; the operator collects them from real peers.
 * A request is not an authority. Only a successful serialized SQL transition mints a grant.
 */
export async function activateSmoke(
  database: DataSource,
  snapshot: RuntimeConfiguration,
  policy: SmokePolicy,
  request: SmokeActivationRequest,
  scope: string,
  authorityUntil: number,
): Promise<object> {
  const now = Date.now();
  const monotonic = performance.now();
  if (
    snapshot.profile !== 'PROTECTED_PRODUCTION' ||
    snapshot.role !== 'API' ||
    !Number.isFinite(Date.parse(snapshot.cutoverAt)) ||
    now < Date.parse(snapshot.cutoverAt) ||
    !request ||
    request.epoch !== snapshot.cutoverEpoch ||
    request.releaseId !== snapshot.releaseId ||
    request.launchId !== snapshot.launchId ||
    !uuid.test(request.commandId) ||
    canonicalRuntimeJson(request.resources) !==
      canonicalRuntimeJson(snapshot.resources) ||
    !Number.isFinite(authorityUntil) ||
    !Number.isSafeInteger(request.expiresAt) ||
    request.expiresAt <= now ||
    request.expiresAt > Math.min(now + 20_000, authorityUntil) ||
    request.expiresAt > policy.notAfter ||
    !Array.isArray(request.readiness) ||
    request.readiness.length !== 3 ||
    new Set(request.readiness.map((r) => r.role)).size !== 3
  )
    throw new Error('SMOKE_ACTIVATION_REJECTED');
  let closure: string | undefined;
  for (const peer of policy.peers) {
    const wire = request.readiness.find((r) => r.role === peer.role);
    if (
      !wire ||
      wire.nonce !== request.commandId ||
      !/^\d{13}$/.test(wire.time) ||
      Math.abs(now - Number(wire.time)) > 15000 ||
      !/^[a-f0-9]{64}$/.test(wire.signature)
    )
      throw new Error('SMOKE_READINESS_REJECTED');
    const expected = controlSignature(
      peer.key,
      peer.role,
      'RESPONSE',
      'status',
      wire.time,
      wire.nonce,
      wire.payload,
    );
    if (
      !timingSafeEqual(
        Buffer.from(expected, 'hex'),
        Buffer.from(wire.signature, 'hex'),
      )
    )
      throw new Error('SMOKE_READINESS_SIGNATURE');
    const row = JSON.parse(wire.payload);
    const required =
      peer.role === 'API'
        ? [
            'RUN_RECOVER',
            'SUBMIT_DISPATCH',
            'SUBMIT_RECOVER',
            'SUBMIT_FINALIZE',
          ]
        : peer.role === 'RUN_WORKER'
          ? ['RUN_PROCESS']
          : ['SUBMIT_PROCESS', 'SUBMIT_FINALIZE'];
    const until = Date.parse(row.validUntil);
    if (
      row.role !== peer.role ||
      row.launchId !== peer.launchId ||
      row.releaseId !== snapshot.releaseId ||
      row.epoch !== snapshot.cutoverEpoch ||
      row.nonce !== request.commandId ||
      row.profile !== 'PROTECTED_PRODUCTION' ||
      row.sourceDigest !== snapshot.sourceDigest ||
      canonicalRuntimeJson(row.resources) !==
        canonicalRuntimeJson(snapshot.resources) ||
      !Number.isSafeInteger(row.at) ||
      now - row.at < 0 ||
      now - row.at > 15000 ||
      !Number.isFinite(until) ||
      request.expiresAt > until ||
      row.processingReady !== true ||
      !Array.isArray(row.permissions) ||
      !required.every((p) => row.permissions.includes(p)) ||
      row.control?.state !== 'CLOSED' ||
      row.control.unsettled !== 0 ||
      !/^\d+$/.test(String(row.control.closureVersion)) ||
      row.admission?.run !== false ||
      row.admission?.submit !== false ||
      !row.counts ||
      Object.keys(row.counts).length !== 7 ||
      Object.values(row.counts).some((v) => v !== 0) ||
      !row.queueCounts ||
      Object.keys(row.queueCounts).length !== 12 ||
      Object.values(row.queueCounts).some((v) => v !== 0) ||
      (closure !== undefined && closure !== row.control.closureVersion)
    )
      throw new Error('SMOKE_READINESS_REJECTED');
    closure = row.control.closureVersion;
  }
  await controlQuery(
    database,
    'SELECT cc_execution_control.smoke_activate($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [
      snapshot.cutoverEpoch,
      scope,
      runtimeDigest(policy),
      policy.accountId,
      snapshot.launchId,
      request.commandId,
      new Date(request.expiresAt),
      closure,
      policy.peers.find((p) => p.role === 'RUN_WORKER')!.launchId,
      policy.peers.find((p) => p.role === 'SUBMISSION_WORKER')!.launchId,
    ],
  );
  const grant = Object.freeze({});
  grants.set(grant, {
    snapshot,
    database,
    until: request.expiresAt,
    monotonic: monotonic + request.expiresAt - now,
    id: request.commandId,
  });
  return grant;
}
export function smokeGrant(
  grant: unknown,
  snapshot: RuntimeConfiguration,
  database: DataSource,
): { until: number; id: string } {
  const proof =
    grant && typeof grant === 'object' ? grants.get(grant) : undefined;
  if (
    !proof ||
    proof.snapshot !== snapshot ||
    proof.database !== database ||
    Date.now() >= proof.until ||
    performance.now() >= proof.monotonic
  )
    throw new Error('SMOKE_AUTHORIZATION_CLOSED');
  return { until: proof.until, id: proof.id };
}
