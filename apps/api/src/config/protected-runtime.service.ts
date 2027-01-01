import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  type OnApplicationBootstrap,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { readFile } from 'node:fs/promises';
import {
  activateSmoke,
  smokeGrant,
  validateSmokePolicy,
  readSmokePolicy,
  productionSmokeSchema,
  type SmokePolicy,
  type SmokeActivationRequest,
} from './production-smoke.js';
import { createServer, type Server } from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  fencedAdmission,
  authenticateControl,
  controlSignature,
  controlQuery,
} from './distributed-admission.js';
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
import {
  runtimeCheck,
  runtimeFailure,
  runtimeFailureCode,
  protectedStartupError,
} from './runtime-diagnostic.js';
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
const admissionContexts = new AsyncLocalStorage<{
  runtime: ProtectedRuntimeService;
  action: 'RUN' | 'SUBMIT';
  flight?: { id: string; token: string };
  identity?: { userId: string; idempotencyKey?: string };
}>();
const liveAdmissionContexts = new WeakSet<object>();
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
  private admissionClosed = false;
  private smokePolicy?: SmokePolicy;
  private smokeSchemaDigest?: string;
  private smokeAuthorization?: object;
  private smokeExpiry?: ReturnType<typeof setTimeout>;
  private admissionControlGeneration = 0;
  private controlServer?: Server;
  private controlDefinitionsDigest?: string;
  private controlVerified = false;
  private smokeWorkSupported = false;
  private startupCheck = runtimeCheck('BOOTSTRAP');
  private readonly startupFailures: ReturnType<typeof runtimeFailure>[] = [];
  readonly #startupCauses: unknown[] = [];
  get requiresAdmissionFence(): boolean {
    return (
      this.snapshot.profile === 'PROTECTED_PRODUCTION' ||
      Boolean(runtimeEnvironment(this.snapshot).EXECUTION_CONTROL_KEY)
    );
  }
  private controlScope(): string {
    return runtimeDigest({
      resources: this.snapshot.resources,
      releaseId: this.snapshot.releaseId,
      epoch: this.snapshot.cutoverEpoch,
    });
  }
  async withAdmission<T>(
    action: 'RUN' | 'SUBMIT',
    operation: () => Promise<T>,
    identity?: { userId: string; idempotencyKey?: string },
  ): Promise<T> {
    this.assert(action === 'RUN' ? 'RUN_ADMIT' : 'SUBMIT_ADMIT', this.database);
    if (!this.requiresAdmissionFence) return operation();
    let smoke;
    if (this.snapshot.profile === 'PROTECTED_PRODUCTION') {
      const proof = smokeGrant(
        this.smokeAuthorization,
        this.snapshot,
        this.database,
      );
      if (
        !this.smokePolicy ||
        identity?.userId !== this.smokePolicy.accountId ||
        !identity.idempotencyKey ||
        !/^[A-Za-z0-9._~-]{1,128}$/.test(identity.idempotencyKey)
      )
        throw new ServiceUnavailableException(
          'Execution admission is unavailable.',
        );
      smoke = {
        userId: identity.userId,
        idempotencyKey: identity.idempotencyKey,
        launchId: this.snapshot.launchId,
        activationId: proof.id,
      };
    }
    return fencedAdmission(
      this.database,
      this.snapshot.cutoverEpoch,
      this.controlScope(),
      action,
      async (flight) => {
        const context = { runtime: this, action, flight, identity };
        liveAdmissionContexts.add(context);
        try {
          return await admissionContexts.run(context, operation);
        } finally {
          liveAdmissionContexts.delete(context);
        }
      },
      smoke,
      smoke ? () => this.invalidateSmoke() : undefined,
    );
  }
  /** Bind before any attempt/quota mutation. Closure never unbinds admitted work. */
  async bindSmokeWork(action: 'RUN' | 'SUBMIT', workId: string): Promise<void> {
    if (this.snapshot.profile !== 'PROTECTED_PRODUCTION') return;
    const context = admissionContexts.getStore();
    if (
      !context ||
      context.runtime !== this ||
      context.action !== action ||
      !liveAdmissionContexts.has(context) ||
      !context.flight ||
      !context.identity
    )
      throw new Error('SMOKE_WORK_CONTEXT_REQUIRED');
    await this.checkSmokeWork(
      action,
      workId,
      context.identity.userId,
      context.identity.idempotencyKey,
      context.flight,
    );
  }
  async assertSmokeWork(
    action: 'RUN' | 'SUBMIT',
    workId: string,
    userId: string,
    idempotencyKey: string | null | undefined,
  ): Promise<void> {
    if (this.snapshot.profile !== 'PROTECTED_PRODUCTION') return;
    this.assert(
      action === 'RUN' ? 'RUN_PROCESS' : 'SUBMIT_PROCESS',
      this.database,
    );
    // A pinned V1 control schema has no smoke admission support. Smoke activation
    // requires V2 including the work verifier; ordinary historical recovery stays valid.
    if (!this.smokeWorkSupported) return;
    await this.checkSmokeWork(action, workId, userId, idempotencyKey);
  }
  async assertSmokeSubmission(workId: string): Promise<void> {
    if (this.snapshot.profile !== 'PROTECTED_PRODUCTION') return;
    this.assert('SUBMIT_PROCESS', this.database);
    if (!this.smokeWorkSupported) return;
    const [row] = await this.database.query(
      'SELECT user_id,idempotency_key FROM submissions WHERE id=$1',
      [workId],
    );
    if (!row) throw new Error('SMOKE_WORK_REJECTED');
    await this.assertSmokeWork(
      'SUBMIT',
      workId,
      row.user_id,
      row.idempotency_key,
    );
  }
  private async checkSmokeWork(
    action: 'RUN' | 'SUBMIT',
    workId: string,
    userId: string,
    key: string | null | undefined,
    flight?: { id: string; token: string },
  ): Promise<void> {
    const [row] = await controlQuery(
      this.database,
      'SELECT cc_execution_control.smoke_work($1,$2,$3,$4,$5,$6,$7,$8,$9) AS allowed',
      [
        this.snapshot.cutoverEpoch,
        this.controlScope(),
        action,
        workId,
        userId,
        key ?? null,
        flight?.id ?? null,
        flight?.token ?? null,
        flight ? null : this.snapshot.launchId,
      ],
    );
    if (row?.allowed !== true) throw new Error('SMOKE_WORK_REJECTED');
  }
  private async closeSmoke(): Promise<void> {
    ++this.admissionControlGeneration;
    this.admissionClosed = true;
    this.smokeAuthorization = undefined;
    clearTimeout(this.smokeExpiry);
    await controlQuery(
      this.database,
      'SELECT cc_execution_control.close($1,$2)',
      [this.snapshot.cutoverEpoch, this.controlScope()],
    );
  }
  private async activateProductionSmoke(
    request: SmokeActivationRequest,
    nonce: unknown,
  ) {
    if (
      this.snapshot.role !== 'API' ||
      this.snapshot.profile !== 'PROTECTED_PRODUCTION'
    )
      throw new Error('Wrong control role.');
    try {
      if (
        !this.smokePolicy ||
        this.snapshot.role !== 'API' ||
        request.commandId !== nonce ||
        this.dependencyDegraded ||
        !this.authority ||
        this.stopped
      )
        throw new Error('SMOKE_ACTIVATION_UNAVAILABLE');
      if (
        !['RUN_ADMIT', 'SUBMIT_ADMIT'].every((p) =>
          this.snapshot.permissions.includes(p as RuntimePermission),
        )
      )
        throw new Error('SMOKE_ADMISSION_NOT_CONFIGURED');
      this.assertDatabaseRead(this.database);
      this.assertRedisResource();
      if (
        !(
          [
            'RUN_RECOVER',
            'SUBMIT_DISPATCH',
            'SUBMIT_RECOVER',
            'SUBMIT_FINALIZE',
          ] as const
        ).every((p) => this.can(p))
      )
        throw new Error('SMOKE_RECOVERY_NOT_READY');
      const generation = this.verificationGeneration,
        epoch = this.redisEpoch,
        controlGeneration = this.admissionControlGeneration,
        started = performance.now();
      const grant = await activateSmoke(
        this.database,
        this.snapshot,
        this.smokePolicy,
        request,
        this.controlScope(),
        Date.parse(this.authority.readiness().validUntil ?? ''),
      );
      if (
        generation !== this.verificationGeneration ||
        controlGeneration !== this.admissionControlGeneration ||
        epoch !== this.redisEpoch ||
        this.dependencyDegraded ||
        this.stopped ||
        performance.now() - started >= 4000
      )
        throw new Error('SMOKE_ACTIVATION_SUPERSEDED');
      this.assertDatabaseRead(this.database);
      this.assertRedisResource();
      this.authority.activateProduction(grant);
      this.smokeAuthorization = grant;
      this.admissionClosed = false;
      for (const permission of ['RUN_ADMIT', 'SUBMIT_ADMIT'] as const)
        if (this.snapshot.permissions.includes(permission))
          this.capabilities.set(permission, this.authority.issue(permission));
      this.smokeExpiry = setTimeout(
        () => {
          void this.closeSmoke().catch(() => this.revokeAll());
        },
        Math.max(0, request.expiresAt - Date.now()),
      );
      this.smokeExpiry.unref();
      return { activationId: request.commandId, expiresAt: request.expiresAt };
    } catch {
      await this.closeSmoke().catch(() => this.revokeAll());
      throw new Error('SMOKE_ACTIVATION_REJECTED');
    }
  }
  async controlRequest(
    action: 'status' | 'close' | 'activate',
    headers: Record<string, unknown>,
    body: string,
  ) {
    const key = runtimeEnvironment(this.snapshot).EXECUTION_CONTROL_KEY;
    if (!this.protected || !key) throw new Error('Control unavailable.');
    authenticateControl(
      key,
      this.snapshot.role,
      action === 'status' ? 'GET' : 'POST',
      action,
      headers,
      body,
    );
    const request = JSON.parse(body || '{}') as Record<string, unknown>;
    if (action === 'activate') {
      const result = await this.activateProductionSmoke(
        request as unknown as SmokeActivationRequest,
        headers['x-cc-nonce'],
      );
      const payload = JSON.stringify(result);
      return {
        payload,
        signature: controlSignature(
          key,
          this.snapshot.role,
          'RESPONSE',
          action,
          String(headers['x-cc-time']),
          String(headers['x-cc-nonce']),
          payload,
        ),
      };
    }
    if (
      Object.keys(request).length !== 1 ||
      request.epoch !== this.snapshot.cutoverEpoch
    )
      throw new Error('Control identity mismatch.');
    if (action === 'close' && this.snapshot.role !== 'API')
      throw new Error('Wrong control role.');
    this.assertDatabaseRead(this.database);
    if (action === 'close') {
      ++this.admissionControlGeneration;
      this.smokeAuthorization = undefined;
      clearTimeout(this.smokeExpiry);
      this.admissionClosed = true; // Restrict locally even if the close commit is ambiguous.
      await controlQuery(
        this.database,
        'SELECT cc_execution_control.close($1,$2)',
        [this.snapshot.cutoverEpoch, this.controlScope()],
      );
    }
    const [control] = await this.database.query(
      'SELECT * FROM cc_execution_control.observe($1,$2)',
      [this.snapshot.cutoverEpoch, this.controlScope()],
    );
    if (
      !control ||
      !['CLOSED', 'OPEN'].includes(control.state) ||
      !/^\d+$/.test(String(control.unsettled)) ||
      !Number.isSafeInteger(Number(control.unsettled)) ||
      !/^\d+$/.test(String(control.closure_version))
    )
      throw new Error('Control state unavailable.');
    if (control.state === 'CLOSED') this.admissionClosed = true;
    const [counts] = await this.database.query(`SELECT
      (SELECT count(*)::int FROM submissions WHERE status<>'COMPLETED') AS submissions,
      (SELECT count(*)::int FROM submission_quota_state WHERE outstanding_submission_id IS NOT NULL) AS outstanding,
      (SELECT count(*)::int FROM execution_lifecycles WHERE state<>'RELEASED') AS executions,
      (SELECT count(*)::int FROM execution_enqueue_attempts a WHERE a.state='OPEN' AND NOT EXISTS(SELECT 1 FROM execution_lifecycles l WHERE l.enqueue_attempt_id=a.enqueue_attempt_id AND l.state='RELEASED')) AS enqueue_attempts,
      (SELECT count(*)::int FROM submission_dispatch_outbox o JOIN submissions s ON s.id=o.submission_id WHERE s.status<>'COMPLETED' OR o.state='CLAIMED') AS outbox,
      (SELECT count(*)::int FROM submission_judge_attempts WHERE state IN ('POTENTIALLY_ACCEPTED','REFERENCE_PERSISTED','AMBIGUOUS') OR (state='PERMANENT_FAILURE' AND intent_authorized_at IS NOT NULL)) AS unresolved_submit_provider,
      (SELECT count(*)::int FROM execution_lifecycles WHERE provider_phase IN ('SUBMITTING','SUBMITTED','OUTCOME_UNKNOWN')) AS unresolved_run_provider`);
    this.assertRedisResource();
    const client = await [...this.redis.values()]
      .find((registration) => !registration.name.includes('blocking'))
      ?.client();
    if (!client) throw new Error('Actual Redis client unavailable.');
    const queueCounts: Record<string, number> = {};
    for (const name of ['code-executions', 'code-submissions'])
      for (const [suffix, command] of [
        ['wait', 'LLEN'],
        ['active', 'LLEN'],
        ['paused', 'LLEN'],
        ['delayed', 'ZCARD'],
        ['prioritized', 'ZCARD'],
        ['waiting-children', 'ZCARD'],
      ]) {
        const value = await client.call(command, `bull:${name}:${suffix}`);
        if (
          typeof value !== 'number' ||
          !Number.isSafeInteger(value) ||
          value < 0
        )
          throw new Error('Queue evidence invalid.');
        queueCounts[name + ':' + suffix] = value;
      }
    if (
      !counts ||
      Object.keys(counts).length !== 7 ||
      Object.values(counts).some(
        (value) =>
          typeof value !== 'number' ||
          !Number.isSafeInteger(value) ||
          value < 0,
      )
    )
      throw new Error('Database drain evidence invalid.');
    const [finalControl] = await this.database.query(
      'SELECT * FROM cc_execution_control.observe($1,$2)',
      [this.snapshot.cutoverEpoch, this.controlScope()],
    );
    if (
      !finalControl ||
      finalControl.state !== control.state ||
      String(finalControl.closure_version) !== String(control.closure_version)
    )
      throw new Error('Closure changed during observation.');
    this.assertDatabaseRead(this.database);
    this.assertRedisResource();
    const payload = JSON.stringify({
      version: 1,
      ...(this.smokePolicy
        ? {
            smokeBudget: await this.database.query(
              'SELECT * FROM cc_execution_control.smoke_status($1,$2)',
              [this.snapshot.cutoverEpoch, this.controlScope()],
            ),
          }
        : {}),
      sourceDigest: this.snapshot.sourceDigest,
      validUntil: this.readiness().validUntil,
      profile: this.snapshot.profile,
      permissions: this.readiness().permissions.filter(
        (p) => control.state === 'OPEN' || !p.endsWith('_ADMIT'),
      ),
      role: this.snapshot.role,
      releaseId: this.snapshot.releaseId,
      launchId: this.snapshot.launchId,
      epoch: this.snapshot.cutoverEpoch,
      resources: this.snapshot.resources,
      at: Date.now(),
      nonce: headers['x-cc-nonce'],
      control: {
        state: control.state,
        closureVersion: String(control.closure_version),
        unsettled: Number(control.unsettled),
      },
      admission: {
        run: control.state === 'OPEN' && this.can('RUN_ADMIT'),
        submit: control.state === 'OPEN' && this.can('SUBMIT_ADMIT'),
      },
      processingReady:
        this.snapshot.role === 'API' ||
        this.starters.some(
          (c) =>
            c.started &&
            c.permission.endsWith('_PROCESS') &&
            this.can(c.permission),
        ),
      counts,
      queueCounts,
    });
    return {
      payload,
      signature: controlSignature(
        key,
        this.snapshot.role,
        'RESPONSE',
        action,
        String(headers['x-cc-time']),
        String(headers['x-cc-nonce']),
        payload,
      ),
    };
  }
  private async verifyControlState(): Promise<void> {
    if (!this.requiresAdmissionFence) return;
    if (!runtimeEnvironment(this.snapshot).EXECUTION_CONTROL_KEY)
      throw new Error('Protected control authentication required.');
    const definitions = await this.database.query(
      "SELECT n.nspname AS schema,p.proname AS name,pg_get_function_identity_arguments(p.oid) AS arguments,pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cc_execution_control' ORDER BY p.proname,p.oid",
    );
    if (
      !(this.smokePolicy
        ? definitions.length === 8
        : [4, 8].includes(definitions.length)) ||
      !this.controlDefinitionsDigest ||
      runtimeDigest(definitions) !== this.controlDefinitionsDigest
    )
      throw new Error('Protected control definitions mismatch.');
    this.smokeWorkSupported = definitions.some(
      (d: { name: string }) => d.name === 'smoke_work',
    );
    if (
      this.smokePolicy &&
      runtimeDigest(await productionSmokeSchema(this.database)) !==
        this.smokeSchemaDigest
    )
      throw new Error('SMOKE_SCHEMA_MISMATCH');
    if (this.smokePolicy) {
      const [privileges] = await this.database.query(`SELECT
        (SELECT bool_and(r.rolname='cc_control_owner' AND NOT r.rolcanlogin AND NOT r.rolsuper
          AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolbypassrls AND p.prosecdef
          AND NOT pg_has_role(current_user,r.oid,'MEMBER')
          AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
        WHERE n.nspname='cc_execution_control') AS functions_safe,
        (SELECT bool_and(NOT has_table_privilege(current_user,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
        FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
        WHERE n.nspname='cc_execution_control' AND t.relkind='r') AS tables_private`);
      if (
        privileges?.functions_safe !== true ||
        privileges?.tables_private !== true
      )
        throw new Error('SMOKE_PRIVILEGES_REJECTED');
    }
    if (!this.initialized && this.smokePolicy) await this.closeSmoke();
    const [row] = await this.database.query(
      'SELECT * FROM cc_execution_control.observe($1,$2)',
      [this.snapshot.cutoverEpoch, this.controlScope()],
    );
    if (!row || !['OPEN', 'CLOSED'].includes(row.state))
      throw new Error('Protected control identity unavailable.');
    this.admissionClosed ||= row.state === 'CLOSED';
    this.controlVerified = true;
  }
  private async startControl(): Promise<void> {
    if (!this.requiresAdmissionFence) return;
    if (!this.controlVerified)
      throw new Error('Control verification unavailable.');
    if (this.snapshot.role === 'API') return;
    this.controlServer = createServer(async (req, res) => {
      const action =
        req.url === '/internal/execution-control/status' && req.method === 'GET'
          ? 'status'
          : undefined;
      if (!action) {
        res.writeHead(404).end();
        return;
      }
      try {
        const body = String(req.headers['x-cc-body'] ?? '');
        if (body.length > 256) throw new Error();
        const result = await boundedRuntimeOperation(
          this.controlRequest(action, req.headers, body),
          5000,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch {
        res.writeHead(503).end('{"code":"CONTROL_UNAVAILABLE"}');
      }
    });
    this.controlServer.requestTimeout = 5000;
    this.controlServer.headersTimeout = 5000;
    await new Promise<void>((resolve, reject) => {
      this.controlServer!.once('error', reject);
      this.controlServer!.listen(
        this.snapshot.role === 'RUN_WORKER' ? 3361 : 3362,
        '127.0.0.1',
        resolve,
      );
    });
  }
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
      const admission = admissionContexts.getStore();
      const existingFlight =
        admission?.runtime === this &&
        liveAdmissionContexts.has(admission) &&
        permission ===
          (admission.action === 'RUN' ? 'RUN_ADMIT' : 'SUBMIT_ADMIT');
      if (
        !genuineRuntimes.has(this) ||
        this.stopped ||
        (this.admissionClosed &&
          permission.endsWith('_ADMIT') &&
          !existingFlight) ||
        this.blocked.has(permission) ||
        (database && database !== this.database)
      )
        throw new Error();
      if (!databaseOnly.has(permission))
        this.verifier?.assertVerifiedRedisBindings();
      if (
        permission.endsWith('_ADMIT') &&
        this.snapshot.profile === 'PROTECTED_PRODUCTION' &&
        !existingFlight
      )
        smokeGrant(this.smokeAuthorization, this.snapshot, this.database);
      if (existingFlight && this.snapshot.profile === 'PROTECTED_PRODUCTION') {
        // Entry already required a genuine admission capability and committed SQL
        // fence. Closing/expiry must not revoke that entry's right to settle.
        // Resource revocation still blocks it; the context cannot escape its callback.
        this.assertDatabaseRead(this.database);
        this.assertRedisResource();
        return;
      }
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
    this.invalidateSmoke();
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
    this.invalidateSmoke();
    this.dependencyDegraded = true;
    for (const permission of this.snapshot.permissions)
      if (!databaseOnly.has(permission) && !redisRecovery.has(permission))
        this.blocked.add(permission);
    this.pauseConsumers();
    this.publishReadiness();
  }
  private invalidateSmoke(): void {
    if (!this.smokeAuthorization) return;
    this.smokeAuthorization = undefined;
    this.admissionClosed = true;
    clearTimeout(this.smokeExpiry);
    void controlQuery(
      this.database,
      'SELECT cc_execution_control.close($1,$2)',
      [this.snapshot.cutoverEpoch, this.controlScope()],
    ).catch(() => undefined);
    // Local closure is immediate; DB expiry independently fences a lost close.
  }
  revokeAll(): void {
    this.invalidateSmoke();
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
        permissions.length <
          readiness.permissions.filter((p) => !p.endsWith('_ADMIT')).length
          ? ('DEGRADED_CLOSED' as const)
          : this.admissionClosed &&
              this.snapshot.profile === 'PROTECTED_PRODUCTION'
            ? 'RECOVERY_ONLY'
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
          this.startupCheck = runtimeCheck('DI_REGISTRATION');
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
          this.startupCheck = runtimeCheck('MANIFEST_READ');
          const parsed: unknown = JSON.parse(
            await readFile(this.snapshot.manifestPath, 'utf8'),
          );
          this.startupCheck = runtimeCheck('MIGRATION_DISCOVERY');
          const migrations = (await loadMigrationCatalog()).map(
            (row) => row.name,
          );
          this.startupCheck = runtimeCheck('MANIFEST_VALIDATE');
          const manifest = validateRuntimeManifest(
            parsed,
            this.snapshot,
            migrations,
          );
          this.controlDefinitionsDigest =
            manifest.verification?.controlDefinitionsDigest;
          const policyFile = runtimeEnvironment(
            this.snapshot,
          ).EXECUTION_SMOKE_POLICY_FILE;
          if (policyFile) {
            this.smokePolicy = validateSmokePolicy(
              await readSmokePolicy(String(policyFile)),
              this.snapshot,
              manifest.operatorSmokePolicySha256!,
              'RECOVERY',
            );
            this.smokeSchemaDigest = manifest.operatorSmokeSchemaSha256;
            if (
              this.smokePolicy.peers.find((p) => p.role === 'API')?.key !==
              runtimeEnvironment(this.snapshot).EXECUTION_CONTROL_KEY
            )
              throw new Error('SMOKE_POLICY_KEY_MISMATCH');
          }
          this.verifier = new RuntimeResourceVerifier(
            this.snapshot,
            this.database,
            manifest,
            migrations,
            [...this.redis.values()],
          );
          this.startupCheck = runtimeCheck('RELEASE_VERIFY');
          await this.verifier.verifyRelease();
          await this.refreshAuthorization(true);
        })(),
      );
      if (this.stopped) throw new Error('Runtime startup cancelled.');
      this.initialized = true;
      this.startupCheck = runtimeCheck('START_CONTROL');
      await this.startControl();
      this.startupCheck = runtimeCheck('START_CONSUMERS');
      await this.startConsumers();
      this.publishReadiness();
      this.scheduleHealth();
    } catch (error) {
      this.startupState = 'DEGRADED_CLOSED';
      this.stopped = true;
      this.revokeAll();
      // Keep the public exception generic. Project codes only, never the raw
      // exception/message/stack, manifest contents, endpoints or credentials.
      try {
        new Logger('ProtectedRuntime').error(
          JSON.stringify({
            type: 'CODECADENCE_RUNTIME_STARTUP_DIAGNOSTIC',
            role: this.snapshot.role,
            stage: this.startupCheck.stage,
            code: runtimeFailureCode(error),
            ...([
              'RELEASE_VERIFY',
              'DATABASE_VERIFY',
              'REDIS_VERIFY',
              'PROVIDER_VERIFY',
            ].includes(this.startupCheck.stage) && this.verifier
              ? { check: this.verifier.diagnosticCheck }
              : {}),
            dependencies: this.startupFailures,
          }),
        );
      } catch {
        /* Logging failure must not weaken fail-closed startup. */
      }
      throw protectedStartupError(error, this.#startupCauses);
    }
  }
  private async refreshAuthorization(initial: boolean): Promise<void> {
    const generation = ++this.verificationGeneration;
    const redisEpoch = this.redisEpoch;
    const verifier = this.verifier!;
    if (initial) this.startupCheck = runtimeCheck('DATABASE_VERIFY');
    await verifier.verifyDatabase();
    if (initial) this.startupCheck = runtimeCheck('CONTROL_VERIFY');
    await this.verifyControlState();
    let redisReady = true,
      providerReady = true;
    try {
      if (initial) this.startupCheck = runtimeCheck('REDIS_VERIFY');
      await verifier.verifyRedis();
    } catch (error) {
      if (initial) {
        this.#startupCauses.push(error);
        this.startupFailures.push(
          runtimeFailure(verifier.diagnosticCheck, error),
        );
      }
      redisReady = false;
      this.revokeRedis();
    }
    try {
      if (initial) this.startupCheck = runtimeCheck('PROVIDER_VERIFY');
      await boundedRuntimeOperation(verifier.verifyProvider());
    } catch (error) {
      if (initial) {
        this.#startupCauses.push(error);
        this.startupFailures.push(
          runtimeFailure(verifier.diagnosticCheck, error),
        );
      }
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
    if (initial) this.startupCheck = runtimeCheck('AUTHORITY_VERIFY');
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
    ) {
      if (this.snapshot.profile === 'PROTECTED_PRODUCTION') {
        if (this.smokeAuthorization && !this.admissionClosed) {
          try {
            next.activateProduction(this.smokeAuthorization);
          } catch {
            await this.closeSmoke();
          }
        }
      } else next.activateLocal();
    }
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
    clearTimeout(this.smokeExpiry);
    if (this.controlServer?.listening)
      await new Promise<void>((resolve) =>
        this.controlServer!.close(() => resolve()),
      );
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
