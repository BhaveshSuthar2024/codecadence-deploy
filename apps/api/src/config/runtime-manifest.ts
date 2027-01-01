import { createHash } from 'node:crypto';
import { redisTransport } from './redis-transport.js';
import { assertMigrationAgreement } from '../../database/migration-registry.js';
import {
  freezeRuntimeValue,
  runtimeEnvironment,
  type RuntimeConfiguration,
} from './runtime-configuration.js';
import {
  ROLE_PERMISSIONS,
  RUNTIME_PROTOCOLS,
  type RuntimeManifest,
  type RuntimePermission,
} from './runtime-contracts.js';

export function canonicalRuntimeJson(value: unknown): string {
  if (Array.isArray(value))
    return `[${value.map(canonicalRuntimeJson).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalRuntimeJson((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  return JSON.stringify(value);
}
export function runtimeDigest(value: unknown): string {
  return createHash('sha256').update(canonicalRuntimeJson(value)).digest('hex');
}
/** Pure validation; expected migrations must come from the authoritative offline catalog. */
export function validateRuntimeManifest(
  input: unknown,
  snapshot: RuntimeConfiguration,
  expectedMigrations: readonly string[],
): Readonly<RuntimeManifest> {
  runtimeEnvironment(snapshot);
  if (!input || typeof input !== 'object' || snapshot.profile === 'DISABLED')
    throw new Error('Protected runtime manifest required.');
  const manifest = input as RuntimeManifest;
  const smoke = runtimeEnvironment(snapshot).EXECUTION_SMOKE_POLICY_FILE;
  if (
    smoke &&
    (snapshot.profile !== 'PROTECTED_PRODUCTION' ||
      snapshot.role !== 'API' ||
      !/^[a-f0-9]{64}$/.test(manifest.operatorSmokePolicySha256 ?? '') ||
      !/^[a-f0-9]{64}$/.test(manifest.operatorSmokeSchemaSha256 ?? ''))
  )
    throw new Error('Pinned production smoke policy required.');
  if (
    !smoke &&
    (manifest.operatorSmokePolicySha256 !== undefined ||
      manifest.operatorSmokeSchemaSha256 !== undefined)
  )
    throw new Error('Unexpected production smoke policy.');
  const expectedTransport = redisTransport(runtimeEnvironment(snapshot));
  if (
    canonicalRuntimeJson(
      manifest.verification?.redis.transport ?? { protocol: 'REDIS_TCP_V1' },
    ) !== canonicalRuntimeJson(expectedTransport)
  )
    throw new Error('Runtime Redis transport manifest mismatch.');
  if (
    manifest.version !== 2 ||
    manifest.profile !== snapshot.profile ||
    manifest.role !== snapshot.role ||
    manifest.releaseId !== snapshot.releaseId ||
    manifest.sourceDigest !== snapshot.sourceDigest ||
    canonicalRuntimeJson(manifest.resources) !==
      canonicalRuntimeJson(snapshot.resources) ||
    canonicalRuntimeJson(manifest.protocols) !==
      canonicalRuntimeJson(RUNTIME_PROTOCOLS) ||
    canonicalRuntimeJson(manifest.policy) !==
      canonicalRuntimeJson(snapshot.policy)
  )
    throw new Error('Runtime manifest identity, protocol or policy mismatch.');
  assertMigrationAgreement(expectedMigrations, manifest.migrations);
  const permissions = manifest.permissions;
  if (
    smoke &&
    (!Array.isArray(permissions) ||
      !permissions.includes('RUN_ADMIT') ||
      !permissions.includes('SUBMIT_ADMIT'))
  )
    throw new Error('Invalid smoke manifest admission ceilings.');
  if (
    !Array.isArray(permissions) ||
    new Set(permissions).size !== permissions.length ||
    permissions.some(
      (permission: RuntimePermission) =>
        !ROLE_PERMISSIONS[snapshot.role].includes(permission),
    )
  )
    throw new Error('Invalid runtime manifest permissions.');
  const cutover = manifest.cutover;
  if (
    !cutover ||
    cutover.epoch !== snapshot.cutoverEpoch ||
    cutover.notBefore !== snapshot.cutoverAt ||
    !['FRESH_RESOURCE', 'NO_HISTORICAL_OUTSTANDING', 'DRAINED'].includes(
      cutover.basis,
    ) ||
    (cutover.basis === 'DRAINED'
      ? !/^[a-f0-9]{64}$/.test(cutover.drainReceiptDigest ?? '')
      : cutover.drainReceiptDigest !== undefined)
  )
    throw new Error('Invalid runtime cutover evidence contract.');
  // Copy allowed fields only; neither callers nor later input mutation can change the contract.
  return freezeRuntimeValue(
    JSON.parse(
      JSON.stringify({
        version: manifest.version,
        ...(manifest.operatorSmokePolicySha256
          ? { operatorSmokePolicySha256: manifest.operatorSmokePolicySha256 }
          : {}),
        ...(manifest.operatorSmokeSchemaSha256
          ? { operatorSmokeSchemaSha256: manifest.operatorSmokeSchemaSha256 }
          : {}),
        profile: manifest.profile,
        role: manifest.role,
        releaseId: manifest.releaseId,
        sourceDigest: manifest.sourceDigest,
        resources: manifest.resources,
        protocols: manifest.protocols,
        migrations: manifest.migrations,
        permissions,
        policy: manifest.policy,
        ...(manifest.verification
          ? { verification: manifest.verification }
          : {}),
        cutover,
      }),
    ) as RuntimeManifest,
  );
}
