import { DataSource } from 'typeorm';
import { redisTransport } from './redis-transport.js';
import {
  freezeRuntimeValue,
  runtimeEnvironment,
  type RuntimeConfiguration,
} from './runtime-configuration.js';
import {
  RUNTIME_PROTOCOLS,
  runtimePurpose,
  type RuntimeManifest,
  type RuntimePermission,
  type RuntimeReadiness,
  type RuntimeResources,
  type RuntimeRole,
  type RuntimeState,
} from './runtime-contracts.js';
import {
  canonicalRuntimeJson,
  runtimeDigest,
  validateRuntimeManifest,
} from './runtime-manifest.js';
import { assertMigrationAgreement } from '../../database/migration-registry.js';
import { smokeGrant } from './production-smoke.js';

/** Not a DI token and not structurally constructible. Runtime identity is checked by WeakMap. */
declare const capabilityBrand: unique symbol;
export interface ApplicationRuntimeCapability {
  readonly [capabilityBrand]: true;
}

export interface RuntimeVerificationEvidence {
  readonly releaseId: string;
  readonly sourceDigest: string;
  readonly role: RuntimeRole;
  readonly resources: RuntimeResources;
  readonly protocols: typeof RUNTIME_PROTOCOLS;
  readonly cutoverEpoch: string;
  readonly cutoverBasis: RuntimeManifest['cutover']['basis'];
  readonly migrations: readonly string[];
  readonly permissions: readonly RuntimePermission[];
  readonly historicalOutstanding: number;
  readonly incompatibleProcesses: number;
  readonly quotaOwnershipConflicts: number;
  readonly quotaSchemaReady: true;
  readonly admissionImplementationReady: true;
  readonly finalizerImplementationReady: true;
  readonly drainReceiptDigest?: string;
}
/** Trusted bootstrap adapter, never operator input. Checks actual connection identities,
 * receipts, provider capabilities, release
 * agreement and quota ownership through this port before returning evidence.
 */
export type RuntimeVerifier = (context: {
  readonly database: DataSource;
  readonly snapshot: RuntimeConfiguration;
  readonly manifest: Readonly<RuntimeManifest>;
}) => Promise<RuntimeVerificationEvidence>;
export interface RuntimeCapabilityContext {
  readonly snapshot: RuntimeConfiguration;
  readonly database: DataSource;
  readonly permission: RuntimePermission;
  readonly role: RuntimeRole;
  readonly releaseId: string;
  readonly resources: RuntimeResources;
  readonly protocols: typeof RUNTIME_PROTOCOLS;
  readonly cutoverEpoch: string;
}
interface Proof {
  authority: RuntimeAuthority;
  generation: number;
  permission: RuntimePermission;
  databaseBinding: string;
  driver: unknown;
  pool: unknown;
}
const proofs = new WeakMap<object, Proof>();

function databaseBinding(
  database: DataSource,
  snapshot: RuntimeConfiguration,
): string {
  const config = runtimeEnvironment(snapshot);
  if (
    !(database instanceof DataSource) ||
    !database.isInitialized ||
    database.options.type !== 'postgres'
  )
    throw new Error('Verified initialized PostgreSQL DataSource required.');
  const options = database.options;
  if (
    options.host !== config.DB_HOST ||
    options.port !== config.DB_PORT ||
    options.database !== config.DB_NAME ||
    options.username !== config.DB_USERNAME ||
    options.password !== config.DB_PASSWORD ||
    options.url ||
    options.replication ||
    (options.extra &&
      (snapshot.role !== 'SUBMISSION_WORKER' ||
        Object.keys(options.extra).some(
          (key) =>
            !['max', 'connectionTimeoutMillis', 'idleTimeoutMillis'].includes(
              key,
            ),
        ) ||
        options.extra.max !==
          Number(config.SUBMISSION_WORKER_CONCURRENCY) + 2 ||
        options.extra.connectionTimeoutMillis !==
          Number(config.SUBMISSION_WORKER_DATABASE_ACQUIRE_TIMEOUT_MS) ||
        options.extra.idleTimeoutMillis !== 30000)) ||
    options.synchronize ||
    options.migrationsRun ||
    options.dropSchema
  )
    throw new Error('Runtime DataSource configuration mismatch.');
  return runtimeDigest(options);
}

/** Factory creates a local authority, not permission. Trusted resource verification and
 * a supported local cutover are required before admission can be authorized.
 */
export function createRuntimeAuthority(options: {
  snapshot: RuntimeConfiguration;
  database: DataSource;
  manifest: unknown;
  migrations: readonly string[];
  verifier: RuntimeVerifier;
}): RuntimeAuthority {
  runtimeEnvironment(options.snapshot);
  const manifest = validateRuntimeManifest(
    options.manifest,
    options.snapshot,
    options.migrations,
  );
  const authority = new RuntimeAuthority(
    options.snapshot,
    options.database,
    manifest,
    options.verifier,
  );
  Object.freeze(authority);
  return authority;
}

class RuntimeAuthority {
  #state: RuntimeState = 'DISABLED';
  #generation = 0;
  #permissions: readonly RuntimePermission[] = [];
  #verifiedBinding = '';
  #driver: unknown;
  #pool: unknown;
  #expiresAt = 0;
  #expiresMonotonicAt = 0;
  constructor(
    readonly snapshot: RuntimeConfiguration,
    readonly database: DataSource,
    private readonly manifest: Readonly<RuntimeManifest>,
    private readonly verifier: RuntimeVerifier,
  ) {}
  get state(): RuntimeState {
    return this.#state;
  }
  async verify(): Promise<void> {
    if (!['DISABLED', 'DEGRADED_CLOSED'].includes(this.#state))
      throw new Error('Invalid verification transition.');
    this.#state = 'VERIFYING';
    const generation = ++this.#generation;
    this.#permissions = [];
    try {
      const binding = databaseBinding(this.database, this.snapshot);
      const driver = this.database.driver;
      const pool = (driver as unknown as { master?: unknown }).master;
      if (!pool) throw new Error('Initialized PostgreSQL pool required.');
      const evidence = await this.verifier({
        database: this.database,
        snapshot: this.snapshot,
        manifest: this.manifest,
      });
      if (generation !== this.#generation || this.#state !== 'VERIFYING')
        throw new Error('Runtime verification superseded.');
      if (
        binding !== databaseBinding(this.database, this.snapshot) ||
        driver !== this.database.driver ||
        pool !==
          (this.database.driver as unknown as { master?: unknown }).master
      )
        throw new Error('Runtime DataSource changed during verification.');
      const expected = this.manifest;
      if (
        evidence.releaseId !== expected.releaseId ||
        evidence.sourceDigest !== expected.sourceDigest ||
        evidence.role !== expected.role ||
        canonicalRuntimeJson(evidence.resources) !==
          canonicalRuntimeJson(expected.resources) ||
        canonicalRuntimeJson(evidence.protocols) !==
          canonicalRuntimeJson(expected.protocols) ||
        evidence.cutoverEpoch !== expected.cutover.epoch ||
        evidence.cutoverBasis !== expected.cutover.basis ||
        evidence.historicalOutstanding !== 0 ||
        evidence.incompatibleProcesses !== 0 ||
        evidence.quotaOwnershipConflicts !== 0 ||
        evidence.quotaSchemaReady !== true ||
        evidence.admissionImplementationReady !== true ||
        evidence.finalizerImplementationReady !== true ||
        (expected.cutover.basis === 'DRAINED' &&
          evidence.drainReceiptDigest !== expected.cutover.drainReceiptDigest)
      )
        throw new Error('Runtime verification evidence mismatch.');
      assertMigrationAgreement(expected.migrations, evidence.migrations);
      if (
        !Array.isArray(evidence.permissions) ||
        new Set(evidence.permissions).size !== evidence.permissions.length ||
        evidence.permissions.some(
          (permission) => !expected.permissions.includes(permission),
        )
      )
        throw new Error('Invalid verified runtime permissions.');
      this.#permissions = Object.freeze(
        this.snapshot.permissions.filter(
          (permission) =>
            expected.permissions.includes(permission) &&
            evidence.permissions.includes(permission),
        ),
      );
      this.#verifiedBinding = binding;
      this.#driver = driver;
      this.#pool = pool;
      this.#expiresAt = Date.now() + 30_000;
      this.#expiresMonotonicAt = performance.now() + 30_000;
      this.#state = 'RECOVERY_ONLY';
    } catch {
      if (generation === this.#generation) this.degrade();
      throw new Error('Application runtime verification failed closed.');
    }
  }
  issue(permission: RuntimePermission): ApplicationRuntimeCapability {
    if (
      (runtimePurpose(permission) === 'ADMISSION' &&
        this.#state !== 'ACTIVE_PROTECTED') ||
      !['RECOVERY_ONLY', 'ARMED', 'ACTIVE_PROTECTED'].includes(this.#state) ||
      Date.now() >= this.#expiresAt ||
      performance.now() >= this.#expiresMonotonicAt ||
      !this.#permissions.includes(permission)
    )
      throw new Error('Application runtime capability unavailable.');
    const databaseBindingValue = databaseBinding(this.database, this.snapshot);
    if (
      databaseBindingValue !== this.#verifiedBinding ||
      this.database.driver !== this.#driver ||
      (this.database.driver as unknown as { master?: unknown }).master !==
        this.#pool
    )
      throw new Error('Runtime DataSource changed after verification.');
    const capability = Object.freeze(
      Object.create(null),
    ) as ApplicationRuntimeCapability;
    proofs.set(capability, {
      authority: this,
      generation: this.#generation,
      permission,
      databaseBinding: databaseBindingValue,
      driver: this.database.driver,
      pool: (this.database.driver as unknown as { master?: unknown }).master,
    });
    return capability;
  }
  matches(proof: Proof, context: RuntimeCapabilityContext): boolean {
    return (
      ['RECOVERY_ONLY', 'ARMED', 'ACTIVE_PROTECTED'].includes(this.#state) &&
      (runtimePurpose(context.permission) !== 'ADMISSION' ||
        this.#state === 'ACTIVE_PROTECTED') &&
      Date.now() < this.#expiresAt &&
      performance.now() < this.#expiresMonotonicAt &&
      proof.generation === this.#generation &&
      proof.permission === context.permission &&
      this.#permissions.includes(context.permission) &&
      context.snapshot === this.snapshot &&
      context.database === this.database &&
      context.role === this.snapshot.role &&
      context.releaseId === this.snapshot.releaseId &&
      canonicalRuntimeJson(context.resources) ===
        canonicalRuntimeJson(this.snapshot.resources) &&
      canonicalRuntimeJson(context.protocols) ===
        canonicalRuntimeJson(RUNTIME_PROTOCOLS) &&
      context.cutoverEpoch === this.snapshot.cutoverEpoch &&
      proof.driver === this.database.driver &&
      proof.pool ===
        (this.database.driver as unknown as { master?: unknown }).master &&
      proof.databaseBinding === databaseBinding(this.database, this.snapshot)
    );
  }
  degrade(): void {
    ++this.#generation;
    this.#permissions = [];
    this.#state = 'DEGRADED_CLOSED';
  }
  activateLocal(): void {
    const config = runtimeEnvironment(this.snapshot);
    if (
      this.#state !== 'RECOVERY_ONLY' ||
      this.snapshot.profile !== 'PROTECTED_LOCAL' ||
      this.snapshot.role !== 'API' ||
      !/^codecadence_local_[a-f0-9]{32}$/.test(config.DB_NAME) ||
      !['FRESH_RESOURCE', 'NO_HISTORICAL_OUTSTANDING'].includes(
        this.manifest.cutover.basis,
      ) ||
      !this.#permissions.some(
        (permission) => runtimePurpose(permission) === 'ADMISSION',
      ) ||
      Date.now() < Date.parse(this.manifest.cutover.notBefore) ||
      Date.now() >= this.#expiresAt ||
      performance.now() >= this.#expiresMonotonicAt
    )
      throw new Error(
        'Verified protected-local cutover authorization is unavailable.',
      );
    if (
      databaseBinding(this.database, this.snapshot) !== this.#verifiedBinding ||
      this.database.driver !== this.#driver ||
      (this.database.driver as unknown as { master?: unknown }).master !==
        this.#pool
    )
      throw new Error('Runtime DataSource changed after verification.');
    this.#state = 'ARMED';
    this.#state = 'ACTIVE_PROTECTED';
  }
  activateProduction(grant: unknown): void {
    const proof = smokeGrant(grant, this.snapshot, this.database);
    if (
      !['RECOVERY_ONLY', 'ACTIVE_PROTECTED'].includes(this.#state) ||
      this.snapshot.profile !== 'PROTECTED_PRODUCTION' ||
      this.snapshot.role !== 'API' ||
      Date.now() < Date.parse(this.manifest.cutover.notBefore) ||
      !this.manifest.operatorSmokePolicySha256 ||
      proof.until > this.#expiresAt ||
      performance.now() >= this.#expiresMonotonicAt ||
      databaseBinding(this.database, this.snapshot) !== this.#verifiedBinding ||
      this.database.driver !== this.#driver ||
      (this.database.driver as unknown as { master?: unknown }).master !==
        this.#pool
    )
      throw new Error('Production smoke authority unavailable.');
    this.#state = 'ARMED';
    this.#state = 'ACTIVE_PROTECTED';
  }
  disable(): void {
    ++this.#generation;
    this.#permissions = [];
    this.#state = 'DISABLED';
  }
  readiness(): RuntimeReadiness {
    return freezeRuntimeValue({
      redisTransport: redisTransport(runtimeEnvironment(this.snapshot)),
      version: 1,
      profile: this.snapshot.profile,
      role: this.snapshot.role,
      state:
        ['RECOVERY_ONLY', 'ARMED', 'ACTIVE_PROTECTED'].includes(this.#state) &&
        (Date.now() >= this.#expiresAt ||
          performance.now() >= this.#expiresMonotonicAt)
          ? 'DEGRADED_CLOSED'
          : this.#state,
      releaseId: this.snapshot.releaseId,
      launchId: this.snapshot.launchId,
      manifestDigest: runtimeDigest(this.manifest),
      resources: this.snapshot.resources,
      protocols: RUNTIME_PROTOCOLS,
      cutoverEpoch: this.snapshot.cutoverEpoch,
      permissions: [...this.#permissions],
      admission: {
        run:
          this.#state === 'ACTIVE_PROTECTED' &&
          this.#permissions.includes('RUN_ADMIT') &&
          Date.now() < this.#expiresAt &&
          performance.now() < this.#expiresMonotonicAt,
        submit:
          this.#state === 'ACTIVE_PROTECTED' &&
          this.#permissions.includes('SUBMIT_ADMIT') &&
          Date.now() < this.#expiresAt &&
          performance.now() < this.#expiresMonotonicAt,
      },
      validUntil: this.#expiresAt
        ? new Date(this.#expiresAt).toISOString()
        : null,
    });
  }
}

export function assertApplicationRuntimeAuthorized(
  capability: unknown,
  context: RuntimeCapabilityContext,
): asserts capability is ApplicationRuntimeCapability {
  const proof =
    capability && typeof capability === 'object'
      ? proofs.get(capability)
      : undefined;
  if (!proof || !proof.authority.matches(proof, context))
    throw new Error('Application runtime authorization required.');
}
