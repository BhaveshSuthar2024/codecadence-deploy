import {
  Injectable,
  ServiceUnavailableException,
  type OnApplicationBootstrap,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { readFile } from 'node:fs/promises';
import { loadMigrationCatalog } from '../../database/migration-registry.js';
import {
  freezeRuntimeValue,
  runtimeEnvironment,
  type RuntimeConfiguration,
} from './runtime-configuration.js';
import {
  assertApplicationRuntimeAuthorized,
  createRuntimeAuthority,
  type ApplicationRuntimeCapability,
} from './runtime-authorization.js';
import { validateRuntimeManifest, runtimeDigest } from './runtime-manifest.js';
import { ExecutionActivationPolicy } from './execution-activation.policy.js';
import {
  RUNTIME_PROTOCOLS,
  type RuntimePermission,
  type RuntimeReadiness,
} from './runtime-contracts.js';
import {
  boundedRuntimeOperation,
  RuntimeResourceVerifier,
  type RedisRuntimeRegistration,
  type RuntimeRedisClient,
} from './runtime-resource.verifier.js';

const genuineRuntimes = new WeakSet<object>();
const databaseOnly = new Set<RuntimePermission>([
  'SUBMIT_FINALIZE',
  'SUBMIT_RECOVER',
]);
const redisRecovery = new Set<RuntimePermission>([
  'RUN_RECOVER',
  'SUBMIT_DISPATCH',
]);

@Injectable()
export class ProtectedRuntimeService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private authority?: ReturnType<typeof createRuntimeAuthority>;
  private verifier?: RuntimeResourceVerifier;
  private readonly redis = new Map<string, RedisRuntimeRegistration>();
  private readonly starters: {
    permission: RuntimePermission;
    start: () => Promise<void> | void;
    pause?: () => Promise<void>;
    paused?: Promise<void>;
    started: boolean;
  }[] = [];
  private readonly capabilities = new Map<
    RuntimePermission,
    ApplicationRuntimeCapability
  >();
  private readonly blocked = new Set<RuntimePermission>();
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private initialized = false;
  private verificationGeneration = 0;
  private redisEpoch = 0;
  private redisVerifiedUntil = 0;
  private databaseVerifiedUntil = 0;
  private databaseOptionsDigest = '';
  private verifiedPool: unknown;
  private databaseMonotonicUntil = 0;
  private redisMonotonicUntil = 0;
  private dependencyDegraded = false;
  private startupState: 'DISABLED' | 'VERIFYING' | 'DEGRADED_CLOSED' =
    'DISABLED';
  private readonly observedClients = new WeakSet<object>();
  private refresh?: Promise<void>;
  constructor(
    readonly snapshot: RuntimeConfiguration,
    readonly database: DataSource,
  ) {
    runtimeEnvironment(snapshot);
    genuineRuntimes.add(this);
  }
  get protected(): boolean {
    return this.snapshot.profile !== 'DISABLED';
  }
  registerRedis(name: string, client: () => Promise<RuntimeRedisClient>): void {
    if (this.initialized || this.redis.has(name))
      throw new Error('Unexpected runtime Redis registration.');
    this.redis.set(name, {
      name,
      client: async () => {
        const actual = await client();
        if (!this.observedClients.has(actual)) {
          this.observedClients.add(actual);
          actual.on('error', () => this.revokeRedis());
          actual.on('close', () => this.revokeRedis());
          // Listener registration is process-local; never write identity markers here.
        }
        return actual;
      },
    });
  }
  async startWhenAuthorized(
    permission: RuntimePermission,
    start: () => Promise<void> | void,
    pause?: () => Promise<void>,
  ): Promise<void> {
    if (!this.snapshot.permissions.includes(permission)) return;
    const consumer = { permission, start, pause, started: false };
    this.starters.push(consumer);
    if (this.initialized) await this.startConsumers();
  }
  private pauseConsumers(): void {
    for (const consumer of this.starters) {
      if (!consumer.pause || !consumer.started || this.can(consumer.permission))
        continue;
      consumer.started = false;
      consumer.paused = boundedRuntimeOperation(
        Promise.resolve().then(consumer.pause),
      ).catch(() => undefined);
    }
  }
  private async startConsumers(): Promise<void> {
    for (const consumer of this.starters) {
      if (consumer.started || !this.can(consumer.permission)) continue;
      if (consumer.paused) await consumer.paused;
      this.assert(consumer.permission);
      consumer.started = true;
      try {
        await boundedRuntimeOperation(Promise.resolve().then(consumer.start));
      } catch (error) {
        consumer.started = false;
        throw error;
      }
    }
  }
  assert(permission: RuntimePermission, database?: DataSource): void {
    try {
      if (
        !genuineRuntimes.has(this) ||
        this.stopped ||
        this.blocked.has(permission) ||
        (database && database !== this.database)
      )
        throw new Error();
      if (!databaseOnly.has(permission))
        this.verifier?.assertVerifiedRedisBindings();
      assertApplicationRuntimeAuthorized(this.capabilities.get(permission), {
        snapshot: this.snapshot,
        database: this.database,
        permission,
        role: this.snapshot.role,
        releaseId: this.snapshot.releaseId,
        resources: this.snapshot.resources,
        protocols: RUNTIME_PROTOCOLS,
        cutoverEpoch: this.snapshot.cutoverEpoch,
      });
    } catch {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code:
          permission === 'SUBMIT_ADMIT'
            ? 'SUBMISSION_ADMISSION_NOT_READY'
            : 'PROTECTED_RUNTIME_NOT_READY',
        message: 'This operation is temporarily unavailable.',
      });
    }
  }
  can(permission: RuntimePermission): boolean {
    try {
      this.assert(permission);
      return true;
    } catch {
      return false;
    }
  }
  revokeRedis(): void {
    ++this.redisEpoch;
    this.redisVerifiedUntil = 0;
    this.redisMonotonicUntil = 0;
    this.dependencyDegraded = true;
    for (const permission of this.snapshot.permissions)
      if (!databaseOnly.has(permission)) this.blocked.add(permission);
    this.pauseConsumers();
    this.publishReadiness();
  }
  revokeProvider(): void {
    this.dependencyDegraded = true;
    for (const permission of this.snapshot.permissions)
      if (!databaseOnly.has(permission) && !redisRecovery.has(permission))
        this.blocked.add(permission);
    this.pauseConsumers();
    this.publishReadiness();
  }
  revokeAll(): void {
    ++this.verificationGeneration;
    this.databaseVerifiedUntil = 0;
    this.redisVerifiedUntil = 0;
    this.dependencyDegraded = true;
    this.authority?.degrade();
    this.capabilities.clear();
    this.pauseConsumers();
    this.publishReadiness();
  }
  private publishReadiness(): void {
    // Optional supervisor channel; observations never grant capabilities.
    if (process.connected && process.send) {
      try {
        process.send(
          { type: 'CODECADENCE_RUNTIME_READINESS', ...this.readiness() },
          () => undefined,
        );
      } catch {
        /* A disconnected observer cannot change authorization. */
      }
    }
  }
  assertDatabaseRead(database: DataSource): void {
    if (
      !genuineRuntimes.has(this) ||
      this.stopped ||
      database !== this.database ||
      !database.isInitialized ||
      (this.protected &&
        (Date.now() >= this.databaseVerifiedUntil ||
          performance.now() >= this.databaseMonotonicUntil ||
          runtimeDigest(database.options) !== this.databaseOptionsDigest ||
          (database.driver as unknown as { master: unknown }).master !==
            this.verifiedPool))
    )
      throw new ServiceUnavailableException(
        'Verified database resource unavailable.',
      );
  }
  assertRedisResource(): void {
    if (
      !genuineRuntimes.has(this) ||
      this.stopped ||
      Date.now() >= this.redisVerifiedUntil ||
      performance.now() >= this.redisMonotonicUntil
    )
      throw new ServiceUnavailableException(
        'Verified Redis resource unavailable.',
      );
    this.verifier?.assertVerifiedRedisBindings();
  }
  readiness(): RuntimeReadiness {
    if (!this.authority)
      return freezeRuntimeValue({
        version: 1,
        profile: this.snapshot.profile,
        role: this.snapshot.role,
        state: this.startupState,
        releaseId: this.snapshot.releaseId,
        launchId: this.snapshot.launchId,
        manifestDigest: null,
        resources: this.snapshot.resources,
        protocols: RUNTIME_PROTOCOLS,
        cutoverEpoch: this.snapshot.cutoverEpoch,
        permissions: [],
        admission: { run: false, submit: false },
        validUntil: null,
      });
    const readiness = this.authority.readiness();
    const permissions = readiness.permissions.filter((permission) =>
      this.can(permission),
    );
    return Object.freeze({
      ...readiness,
      state:
        this.dependencyDegraded ||
        permissions.length < readiness.permissions.length
          ? ('DEGRADED_CLOSED' as const)
          : readiness.state,
      permissions: Object.freeze(permissions),
      admission: {
        run: this.can('RUN_ADMIT'),
        submit: this.can('SUBMIT_ADMIT'),
      },
    });
  }
  async onApplicationBootstrap(): Promise<void> {
    if (!this.protected) {
      this.initialized = true;
      return;
    }
    this.startupState = 'VERIFYING';
    try {
      await boundedRuntimeOperation(
        (async () => {
          const expected =
            this.snapshot.role === 'API'
              ? ['run-quota', 'run-queue', 'submission-queue']
              : this.snapshot.role === 'RUN_WORKER'
                ? [
                    'run-quota',
                    ...(this.snapshot.permissions.includes('RUN_PROCESS')
                      ? ['run-worker', 'run-worker-blocking']
                      : []),
                  ]
                : ['submission-worker', 'submission-worker-blocking'];
          if (
            this.redis.size !== expected.length ||
            expected.some((name) => !this.redis.has(name))
          )
            throw new Error(
              'Required actual DI Redis clients are missing or unexpected.',
            );
          const parsed: unknown = JSON.parse(
            await readFile(this.snapshot.manifestPath, 'utf8'),
          );
          const migrations = (await loadMigrationCatalog()).map(
            (row) => row.name,
          );
          const manifest = validateRuntimeManifest(
            parsed,
            this.snapshot,
            migrations,
          );
          this.verifier = new RuntimeResourceVerifier(
            this.snapshot,
            this.database,
            manifest,
            migrations,
            [...this.redis.values()],
          );
          await this.verifier.verifyRelease();
          await this.refreshAuthorization(true);
        })(),
      );
      if (this.stopped) throw new Error('Runtime startup cancelled.');
      this.initialized = true;
      await this.startConsumers();
      this.publishReadiness();
      this.scheduleHealth();
    } catch {
      this.startupState = 'DEGRADED_CLOSED';
      this.stopped = true;
      this.revokeAll();
      throw new Error('Protected runtime startup failed closed.');
    }
  }
  private async refreshAuthorization(initial: boolean): Promise<void> {
    const generation = ++this.verificationGeneration;
    const redisEpoch = this.redisEpoch;
    const verifier = this.verifier!;
    await verifier.verifyDatabase();
    let redisReady = true,
      providerReady = true;
    try {
      await verifier.verifyRedis();
    } catch {
      redisReady = false;
      this.revokeRedis();
    }
    try {
      await boundedRuntimeOperation(verifier.verifyProvider());
    } catch {
      providerReady = false;
      this.revokeProvider();
    }
    if (redisEpoch !== this.redisEpoch) redisReady = false;
    if (initial && (!redisReady || !providerReady))
      throw new Error('Runtime dependencies not verified.');
    const permissions = this.snapshot.permissions.filter(
      (permission) =>
        databaseOnly.has(permission) ||
        (redisReady && (redisRecovery.has(permission) || providerReady)),
    );
    const next = createRuntimeAuthority({
      snapshot: this.snapshot,
      database: this.database,
      manifest: verifier.manifest,
      migrations: verifier.migrations,
      verifier: async () => {
        verifier.assertVerifiedDatabaseBinding();
        return verifier.evidence(permissions);
      },
    });
    await next.verify();
    if (
      redisReady &&
      providerReady &&
      permissions.some((permission) => permission.endsWith('_ADMIT'))
    )
      next.activateLocal();
    if (this.stopped || generation !== this.verificationGeneration) {
      next.disable();
      return;
    }
    this.databaseVerifiedUntil = Date.now() + 30_000;
    this.databaseMonotonicUntil = performance.now() + 30_000;
    this.databaseOptionsDigest = runtimeDigest(this.database.options);
    this.verifiedPool = (
      this.database.driver as unknown as { master: unknown }
    ).master;
    this.authority?.degrade();
    this.authority = next;
    this.capabilities.clear();
    this.blocked.clear();
    this.redisVerifiedUntil = redisReady ? Date.now() + 30_000 : 0;
    this.redisMonotonicUntil = redisReady ? performance.now() + 30_000 : 0;
    this.dependencyDegraded = !redisReady || !providerReady;
    for (const permission of permissions) {
      if (permission.endsWith('_ADMIT') && next.state !== 'ACTIVE_PROTECTED')
        continue;
      this.capabilities.set(permission, next.issue(permission));
    }
    if (this.initialized) await this.startConsumers();
  }
  private scheduleHealth(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.refresh = boundedRuntimeOperation(this.refreshAuthorization(false))
        .catch(() => this.revokeAll())
        .finally(() => {
          this.refresh = undefined;
          this.publishReadiness();
          this.scheduleHealth();
        });
    }, 5000);
    this.timer.unref();
  }
  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    this.revokeAll();
    if (this.refresh)
      await boundedRuntimeOperation(this.refresh).catch(() => undefined);
  }
}

/** Existing isolated unit/integration fixtures retain their separate authorization.
 * An application runtime always carries a genuine service and cannot use that exception.
 */
export function assertRuntimePermission(
  runtime: ProtectedRuntimeService | undefined,
  permission: RuntimePermission,
  database?: DataSource,
  stage41?: ExecutionActivationPolicy,
): void {
  if (runtime && genuineRuntimes.has(runtime))
    return runtime.assert(permission, database);
  if (
    !runtime &&
    stage41 instanceof ExecutionActivationPolicy &&
    stage41.isIntegration
  )
    return;
  if (!runtime && process.env.NODE_ENV === 'test') return;
  throw new ServiceUnavailableException({
    statusCode: 503,
    code:
      permission === 'SUBMIT_ADMIT'
        ? 'SUBMISSION_ADMISSION_NOT_READY'
        : 'PROTECTED_RUNTIME_NOT_READY',
    message: 'Protected runtime authorization required.',
  });
}
