import { createHash } from 'node:crypto';
import { runtimeCheck, type RuntimeCheck } from './runtime-diagnostic.js';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DataSource,
  DefaultNamingStrategy,
  getMetadataArgsStorage,
} from 'typeorm';
import { assertAppliedMigrations } from '../../database/migration-registry.js';
import {
  runtimeEnvironment,
  type RuntimeConfiguration,
} from './runtime-configuration.js';
import { runtimeDigest } from './runtime-manifest.js';
import {
  RUNTIME_PROTOCOLS,
  type RuntimeManifest,
  type RuntimePermission,
} from './runtime-contracts.js';
import type { RuntimeVerificationEvidence } from './runtime-authorization.js';
import {
  assertRedisTransportOptions,
  redisTransport,
  verifiedRedisSocket,
} from './redis-transport.js';
import type { TLSSocket } from 'node:tls';
import { Submission } from '../judging/entities/submission.entity.js';
import { SubmissionTestResult } from '../judging/entities/submission-test-result.entity.js';
import { SubmissionQuotaState } from '../judging/submissions/entities/submission-quota-state.entity.js';
import { SubmissionJudgeAttempt } from '../judging/submissions/entities/submission-judge-attempt.entity.js';
import { SubmissionDispatchOutbox } from '../judging/submissions/entities/submission-dispatch-outbox.entity.js';
import { ExecutionLifecycle } from '../judging/execution/entities/execution-lifecycle.entity.js';
import { ExecutionEnqueueAttempt } from '../judging/execution/entities/execution-enqueue-attempt.entity.js';
import { ExecutionIdempotencyKey } from '../judging/execution/entities/execution-idempotency-key.entity.js';
import { ExecutionIdempotencyGeneration } from '../judging/execution/entities/execution-idempotency-generation.entity.js';
import { UserProblemProgress } from '../learner-activity/entities/user-problem-progress.entity.js';
import { ProblemStat } from '../problem-statistics/entities/problem-stat.entity.js';

export const RUNTIME_READINESS_DEADLINE_MS = 15_000;
export const REDIS_RUNTIME_MARKER = 'codecadence:runtime:resource-identity';
export interface RuntimeRedisClient {
  readonly connector?: { readonly stream?: unknown };
  readonly options: Record<string, unknown>;
  status: string;
  connect(): Promise<unknown>;
  get(key: string): Promise<unknown>;
  info(section: string): Promise<string>;
  call(command: string, ...args: string[]): Promise<unknown>;
  on(event: string, callback: () => void): unknown;
}
export interface RedisRuntimeRegistration {
  readonly name: string;
  readonly client: () => Promise<RuntimeRedisClient>;
}
export function runtimeConnectionName(
  snapshot: Pick<RuntimeConfiguration, 'releaseId' | 'cutoverEpoch' | 'role'>,
): string {
  return `cc:${runtimeDigest([snapshot.releaseId, snapshot.cutoverEpoch, RUNTIME_PROTOCOLS]).slice(0, 24)}:${snapshot.role}`;
}
/** Shared by the verifier and the operator's read-only transition preflight. */
export const RUNTIME_DATABASE_CLIENTS_QUERY = `SELECT application_name FROM pg_stat_activity WHERE datname=current_database()
        AND backend_type='client backend' AND pid<>pg_backend_pid()`;
export function runtimeCompatibleDatabaseConnectionNames(
  snapshot: Pick<RuntimeConfiguration, 'releaseId' | 'cutoverEpoch'>,
): readonly string[] {
  return (['API', 'RUN_WORKER', 'SUBMISSION_WORKER'] as const).map((role) =>
    runtimeConnectionName({ ...snapshot, role }),
  );
}
export async function boundedRuntimeOperation<T>(
  operation: Promise<T>,
  milliseconds = RUNTIME_READINESS_DEADLINE_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Runtime readiness deadline exceeded.')),
          milliseconds,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export async function runtimeReleaseFiles(
  root = fileURLToPath(new URL('../../', import.meta.url)),
) {
  const files: { path: string; sha256: string }[] = [];
  async function walk(directory: string) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if (item.isSymbolicLink())
        throw new Error('Runtime code must not contain symlinks.');
      const path = resolve(directory, item.name);
      if (item.isDirectory()) await walk(path);
      else if (
        /\.(?:ts|js)$/.test(item.name) &&
        !/\.(?:d|spec)\.ts$/.test(item.name) &&
        !/\.spec\.js$/.test(item.name)
      )
        files.push({
          path: relative(root, path).replaceAll('\\', '/'),
          sha256: createHash('sha256')
            .update(await readFile(path))
            .digest('hex'),
        });
    }
  }
  await walk(resolve(root, 'src'));
  await walk(resolve(root, 'database'));
  return files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}
type RuntimeSchemaIdentity = {
  table: string;
  name: string;
  kind: 'CONSTRAINT' | 'INDEX' | 'TRIGGER' | 'FUNCTION';
};
export function requiredRuntimeSchema(): RuntimeSchemaIdentity[] {
  const targets = new Set<Function>([
    Submission,
    SubmissionTestResult,
    SubmissionQuotaState,
    SubmissionJudgeAttempt,
    SubmissionDispatchOutbox,
    ExecutionLifecycle,
    ExecutionEnqueueAttempt,
    ExecutionIdempotencyKey,
    ExecutionIdempotencyGeneration,
    UserProblemProgress,
    ProblemStat,
  ]);
  const metadata = getMetadataArgsStorage();
  const table = (target: unknown) =>
    metadata.tables.find((row) => row.target === target)?.name;
  const result = [
    ...metadata.checks,
    ...metadata.uniques,
    ...metadata.foreignKeys,
  ]
    .filter(
      (row) => typeof row.target === 'function' && targets.has(row.target),
    )
    .map((row): RuntimeSchemaIdentity => ({
      table: table(row.target)!,
      name: row.name!,
      kind: 'CONSTRAINT',
    }));
  for (const row of metadata.joinColumns) {
    if (
      typeof row.target === 'function' &&
      targets.has(row.target) &&
      row.foreignKeyConstraintName
    )
      result.push({
        table: table(row.target)!,
        name: row.foreignKeyConstraintName,
        kind: 'CONSTRAINT',
      });
  }
  for (const row of metadata.indices) {
    if (
      typeof row.target === 'function' &&
      targets.has(row.target) &&
      row.unique
    )
      result.push({
        table: table(row.target)!,
        // The original execution migration implements these as named UNIQUE
        // constraints. PostgreSQL creates backing indexes with the same name.
        name: [
          'uq_execution_attempt_identity',
          'uq_execution_attempt_base_identity',
          'uq_execution_idempotency_owner_key',
          'uq_execution_generation_identity',
          'uq_execution_generation_attempt_identity',
        ].includes(row.name!)
          ? row.name!.replace(/^uq_/, 'UQ_')
          : row.name!,
        kind: 'INDEX',
      });
  }
  for (const target of targets) {
    const primary = metadata.columns.filter(
      (column) => column.target === target && column.options.primary,
    );
    if (!primary.length)
      throw new Error('Missing runtime entity primary-key metadata.');
    // These historical migrations use explicit PK names rather than TypeORM defaults.
    const historicalNames: Readonly<Record<string, string>> = {
      execution_enqueue_attempts: 'PK_execution_enqueue_attempts',
      execution_idempotency_keys: 'PK_execution_idempotency_keys',
      execution_idempotency_generations: 'PK_execution_idempotency_generations',
      execution_lifecycles: 'PK_execution_lifecycles',
      submission_judge_attempts: 'pk_submission_judge_attempts',
      submission_dispatch_outbox: 'pk_submission_dispatch_outbox',
    };
    const name =
      primary[0].options.primaryKeyConstraintName ??
      historicalNames[table(target)!] ??
      new DefaultNamingStrategy().primaryKeyName(
        table(target)!,
        primary.map((column) => column.options.name ?? column.propertyName),
      );
    result.push({ table: table(target)!, name, kind: 'CONSTRAINT' });
  }
  for (const [tableName, name] of [
    ['submissions', 'trg_submissions_prevent_schema_version_transition'],
    ['submissions', 'trg_submissions_output_policy'],
    ['submission_judge_attempts', 'trg_submission_attempt_evidence'],
  ])
    result.push({ table: tableName, name, kind: 'TRIGGER' });
  for (const name of [
    'prevent_submission_schema_version_transition',
    'enforce_submission_output_policy',
    'guard_submission_attempt_evidence',
  ])
    result.push({ table: 'functions', name, kind: 'FUNCTION' });
  if (result.some((row) => !row.table || !row.name))
    throw new Error('Incomplete required runtime schema catalog.');
  return [
    ...new Map(
      result.map((row) => [`${row.kind}:${row.table}:${row.name}`, row]),
    ).values(),
  ];
}

export class RuntimeResourceVerifier {
  private check: RuntimeCheck = runtimeCheck('NOT_STARTED');
  get diagnosticCheck() {
    return this.check;
  }
  private readonly clients = new Map<string, RuntimeRedisClient>();
  private readonly redisOptions = new Map<string, string>();
  private readonly redisSockets = new Map<string, TLSSocket | undefined>();
  private databaseProof?: {
    driver: unknown;
    pool: unknown;
    optionsDigest: string;
  };
  private freshVerified = false;
  constructor(
    readonly snapshot: RuntimeConfiguration,
    readonly database: DataSource,
    readonly manifest: Readonly<RuntimeManifest>,
    readonly migrations: readonly string[],
    readonly registrations: readonly RedisRuntimeRegistration[],
  ) {}

  async verifyDatabase(): Promise<void> {
    this.check = runtimeCheck('POSTGRES_VERIFY');
    const driver = this.database.driver;
    const pool = (driver as unknown as { master?: unknown })?.master;
    const optionsDigest = runtimeDigest(this.database.options);
    if (!this.database.isInitialized || !pool)
      throw new Error('Runtime database pool unavailable.');
    const config = runtimeEnvironment(this.snapshot);
    const pins = this.manifest.verification;
    if (!pins) throw new Error('Runtime verification pins required.');
    this.check = runtimeCheck('POSTGRES_TRANSACTION_BEGIN');
    await boundedRuntimeOperation(
      this.database.transaction(async (manager) => {
        this.check = runtimeCheck('POSTGRES_READ_ONLY');
        await manager.query('SET TRANSACTION READ ONLY');
        this.check = runtimeCheck('POSTGRES_TIMEOUT_SETTINGS');
        await manager.query(
          "SELECT set_config('statement_timeout','5000',true),set_config('lock_timeout','1000',true)",
        );
        this.check = runtimeCheck('POSTGRES_IDENTITY_QUERY');
        const [identity] =
          await manager.query(`SELECT current_database() AS database,current_user AS role,
        inet_server_addr()::text AS address,inet_server_port() AS port,
        (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS oid,
        (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier,
        current_setting('application_name') AS application_name`);
        const expected = pins.postgres;
        this.check = runtimeCheck('POSTGRES_IDENTITY_COMPARE');
        if (
          !identity ||
          identity.database !== config.DB_NAME ||
          identity.role !== config.DB_USERNAME ||
          identity.address !== expected.serverAddress ||
          identity.port !== expected.serverPort ||
          identity.oid !== expected.databaseOid ||
          identity.system_identifier !== expected.systemIdentifier ||
          identity.application_name !== runtimeConnectionName(this.snapshot) ||
          runtimeDigest([identity.system_identifier, identity.oid]) !==
            this.snapshot.resources.postgres
        )
          throw new Error('Actual PostgreSQL resource identity mismatch.');
        const useReceiptReader =
          this.snapshot.profile === 'PROTECTED_PRODUCTION' ||
          Boolean(expected.receiptReaderDefinitionSha256);
        if (useReceiptReader) {
          this.check = runtimeCheck('POSTGRES_RECEIPT_READER_QUERY');
          const [reader] = await manager.query(
            `SELECT pg_get_functiondef(p.oid) AS definition,r.rolname AS owner,p.prosecdef AS definer,p.provolatile AS volatility,r.rolcanlogin AS login,r.rolsuper AS superuser,r.rolcreaterole AS create_role,r.rolcreatedb AS create_db,r.rolbypassrls AS bypass,
            has_any_column_privilege(current_user,'public.migrations','SELECT') AS direct_read,
            has_table_privilege(r.oid,'public.migrations','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS owner_write,
            pg_has_role(current_user,r.oid,'USAGE') AS owner_member,
            EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
            FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='cc_verification' AND p.proname='migration_receipts' AND p.pronargs=0`,
          );
          this.check = runtimeCheck('POSTGRES_RECEIPT_READER_COMPARE');
          if (
            !reader ||
            reader.owner !== 'cc_receipt_owner' ||
            [
              'login',
              'superuser',
              'create_role',
              'create_db',
              'bypass',
              'direct_read',
              'owner_write',
              'owner_member',
              'public_execute',
            ].some((field) => reader[field] !== false) ||
            reader.definer !== true ||
            reader.volatility !== 's' ||
            !/^[a-f0-9]{64}$/.test(
              expected.receiptReaderDefinitionSha256 ?? '',
            ) ||
            createHash('sha256').update(reader.definition).digest('hex') !==
              expected.receiptReaderDefinitionSha256
          )
            throw new Error('Migration receipt reader identity mismatch.');
        }
        this.check = runtimeCheck('POSTGRES_MIGRATION_RECEIPTS_QUERY');
        const receipts = await manager.query(
          useReceiptReader
            ? 'SELECT name,timestamp FROM cc_verification.migration_receipts()'
            : 'SELECT name,timestamp FROM public.migrations ORDER BY timestamp,id',
        );
        this.check = runtimeCheck('POSTGRES_MIGRATION_RECEIPTS_COMPARE');
        assertAppliedMigrations(this.migrations, receipts);
        this.check = runtimeCheck('POSTGRES_SCHEMA_QUERY');
        const definitions = await manager.query(`
        SELECT 'CONSTRAINT' AS kind,t.relname AS "table",c.conname AS name,pg_get_constraintdef(c.oid) AS definition,
        (c.contype<>'f' OR NOT EXISTS(SELECT 1 FROM pg_trigger fk WHERE fk.tgconstraint=c.oid AND fk.tgenabled NOT IN ('O','A'))) AS enabled
        FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public'
        UNION ALL SELECT 'INDEX',t.relname,i.relname,pg_get_indexdef(i.oid),x.indisvalid AND x.indisready
        FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public'
        UNION ALL SELECT 'TRIGGER',t.relname,g.tgname,pg_get_triggerdef(g.oid),g.tgenabled IN ('O','A')
        FROM pg_trigger g JOIN pg_class t ON t.oid=g.tgrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND NOT g.tgisinternal
        UNION ALL SELECT 'FUNCTION','functions',p.proname,pg_get_functiondef(p.oid),true
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prorettype='trigger'::regtype`);
        this.check = runtimeCheck('POSTGRES_SCHEMA_COMPARE');
        for (const required of requiredRuntimeSchema()) {
          const pin = pins.constraints.filter(
            (row) =>
              row.table === required.table &&
              row.name === required.name &&
              (row.kind ?? 'CONSTRAINT') === required.kind,
          );
          const actual = definitions.filter(
            (row: Record<string, unknown>) =>
              row.table === required.table &&
              row.name === required.name &&
              row.kind === required.kind,
          );
          if (
            pin.length !== 1 ||
            actual.length !== 1 ||
            !actual[0].enabled ||
            createHash('sha256').update(actual[0].definition).digest('hex') !==
              pin[0].definitionSha256
          )
            throw new Error('Required runtime schema definition mismatch.');
        }
        this.check = runtimeCheck('POSTGRES_CLIENTS_QUERY');
        const processes = await manager.query(RUNTIME_DATABASE_CLIENTS_QUERY);
        const compatible = runtimeCompatibleDatabaseConnectionNames(
          this.snapshot,
        );
        this.check = runtimeCheck('POSTGRES_CLIENTS_COMPARE');
        if (
          processes.some(
            (row: { application_name: string }) =>
              !compatible.includes(row.application_name),
          )
        )
          throw new Error('Incompatible database client process exists.');
        this.check = runtimeCheck('POSTGRES_CUTOVER_QUERY');
        const [counts] = await manager.query(`SELECT
        (SELECT count(*)::int FROM submissions s WHERE status<>'COMPLETED' AND NOT EXISTS
          (SELECT 1 FROM submission_quota_state q WHERE q.user_id=s.user_id AND q.outstanding_submission_id=s.id)) AS historical,
        (SELECT count(*)::int FROM submission_quota_state q LEFT JOIN submissions s ON s.id=q.outstanding_submission_id AND s.user_id=q.user_id
          WHERE q.outstanding_submission_id IS NOT NULL AND (s.id IS NULL OR s.status='COMPLETED')) AS conflicts,
        (SELECT count(*)::int FROM submissions) AS submissions,
        (SELECT count(*)::int FROM execution_lifecycles) AS executions`);
        this.check = runtimeCheck('POSTGRES_CUTOVER_COMPARE');
        if (
          counts.historical !== 0 ||
          counts.conflicts !== 0 ||
          (this.manifest.cutover.basis === 'FRESH_RESOURCE' &&
            !this.freshVerified &&
            (counts.submissions !== 0 || counts.executions !== 0))
        )
          throw new Error(
            'Runtime cutover or quota ownership is inconsistent.',
          );
      }),
    );
    this.check = runtimeCheck('POSTGRES_BINDING_COMPARE');
    if (
      driver !== this.database.driver ||
      pool !==
        (this.database.driver as unknown as { master?: unknown }).master ||
      optionsDigest !== runtimeDigest(this.database.options)
    )
      throw new Error('Database binding changed during verification.');
    this.databaseProof = { driver, pool, optionsDigest };
    this.freshVerified = true;
  }
  assertVerifiedDatabaseBinding(): void {
    const proof = this.databaseProof;
    if (
      !proof ||
      proof.driver !== this.database.driver ||
      proof.pool !==
        (this.database.driver as unknown as { master?: unknown }).master ||
      proof.optionsDigest !== runtimeDigest(this.database.options)
    )
      throw new Error('Verified database binding changed.');
  }
  async verifyRedis(): Promise<void> {
    this.check = runtimeCheck('REDIS_PINS');
    const config = runtimeEnvironment(this.snapshot),
      pin = this.manifest.verification?.redis;
    if (
      !pin ||
      pin.markerKey !== REDIS_RUNTIME_MARKER ||
      !this.registrations.length
    )
      throw new Error('Redis identity pins/clients required.');
    const expectedTransport = redisTransport(config);
    if (
      (pin.transport
        ? runtimeDigest(pin.transport)
        : runtimeDigest({ protocol: 'REDIS_TCP_V1' })) !==
      runtimeDigest(expectedTransport)
    )
      throw new Error('Redis manifest transport agreement failed.');
    for (const registration of this.registrations) {
      this.check = runtimeCheck('REDIS_CLIENT_READY', registration.name);
      const client = await boundedRuntimeOperation(registration.client());
      this.check = runtimeCheck('REDIS_CLIENT_OPTIONS', registration.name);
      const options = client.options;
      if (
        options.host !== config.EXECUTION_REDIS_HOST ||
        options.port !== config.EXECUTION_REDIS_PORT ||
        (options.username || 'default') !==
          (config.EXECUTION_REDIS_USERNAME || 'default') ||
        (options.password || '') !== config.EXECUTION_REDIS_PASSWORD ||
        Number(options.db ?? 0) !== pin.database ||
        options.keyPrefix ||
        options.path ||
        options.sentinels
      )
        throw new Error('Actual DI Redis client configuration mismatch.');
      assertRedisTransportOptions(options, expectedTransport);
      if (
        this.clients.has(registration.name) &&
        this.clients.get(registration.name) !== client
      )
        throw new Error('DI Redis client identity changed.');
      if (client.status === 'wait') {
        this.check = runtimeCheck('REDIS_CONNECT', registration.name);
        await boundedRuntimeOperation(client.connect());
      }
      this.check = runtimeCheck('REDIS_TLS_SOCKET', registration.name);
      const optionsDigest = runtimeDigest(client.options);
      const socket = verifiedRedisSocket(client, expectedTransport);
      this.check = runtimeCheck('REDIS_IDENTITY_COMMANDS', registration.name);
      const [marker, info, username] = await boundedRuntimeOperation(
        Promise.all([
          client.get(pin.markerKey),
          client.info('server'),
          client.call('ACL', 'WHOAMI'),
        ]),
      );
      this.check = runtimeCheck('REDIS_IDENTITY_COMPARE', registration.name);
      if (
        client.options !== options ||
        optionsDigest !== runtimeDigest(client.options) ||
        verifiedRedisSocket(client, expectedTransport) !== socket ||
        marker !== this.snapshot.resources.redis ||
        !/^[a-f0-9]{40}$/.test(pin.runId) ||
        !info.split(/\r?\n/).includes(`run_id:${pin.runId}`) ||
        username !== (config.EXECUTION_REDIS_USERNAME || 'default')
      )
        throw new Error('Actual Redis resource identity mismatch.');
      this.clients.set(registration.name, client);
      this.redisOptions.set(registration.name, runtimeDigest(client.options));
      this.redisSockets.set(
        registration.name,
        verifiedRedisSocket(client, expectedTransport),
      );
    }
  }
  assertVerifiedRedisBindings(): void {
    if (!this.clients.size || this.clients.size !== this.registrations.length)
      throw new Error('Verified Redis clients unavailable.');
    for (const [name, client] of this.clients) {
      if (
        client.status !== 'ready' ||
        this.redisOptions.get(name) !== runtimeDigest(client.options)
      )
        throw new Error('Verified DI Redis client binding changed.');
      const transport = this.manifest.verification?.redis.transport ?? {
        protocol: 'REDIS_TCP_V1' as const,
      };
      if (
        verifiedRedisSocket(client, transport) !== this.redisSockets.get(name)
      )
        throw new Error(
          'Verified Redis TLS socket changed; fresh resource verification required.',
        );
    }
  }
  async verifyRelease(): Promise<void> {
    this.check = runtimeCheck('RELEASE_VERIFY');
    const pins = this.manifest.verification;
    if (
      !pins ||
      runtimeDigest(pins.files) !== this.snapshot.sourceDigest ||
      runtimeDigest(await runtimeReleaseFiles()) !== this.snapshot.sourceDigest
    )
      throw new Error('Runtime release artifact mismatch.');
    if (
      pins.files.some(
        (row) =>
          isAbsolute(row.path) ||
          row.path.includes('..') ||
          !/^[a-f0-9]{64}$/.test(row.sha256),
      )
    )
      throw new Error('Invalid runtime artifact file contract.');
  }
  async verifyProvider(): Promise<void> {
    this.check = runtimeCheck('PROVIDER_METADATA');
    const config = runtimeEnvironment(this.snapshot),
      pins = this.manifest.verification?.provider;
    if (!pins) throw new Error('Provider verification pins required.');
    const responses = await Promise.all(
      ['/about', '/config_info'].map(async (path) => {
        const response = await fetch(config.JUDGE0_URL + path, {
          headers: config.JUDGE0_AUTH_TOKEN
            ? { 'X-Auth-Token': config.JUDGE0_AUTH_TOKEN }
            : {},
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        });
        if (!response.ok) throw new Error('Provider readiness failed.');
        if (!response.body) throw new Error('Provider readiness body missing.');
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        try {
          for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            bytes += chunk.value.byteLength;
            if (bytes > 262144)
              throw new Error('Provider readiness envelope exceeded.');
            chunks.push(chunk.value);
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<
          string,
          unknown
        >;
      }),
    );
    this.check = runtimeCheck('PROVIDER_IDENTITY_COMPARE');
    if (
      responses[0].version !== pins.version ||
      runtimeDigest(responses[1]) !== pins.configurationDigest ||
      runtimeDigest([
        config.JUDGE0_URL,
        pins.version,
        pins.configurationDigest,
      ]) !== this.snapshot.resources.provider
    )
      throw new Error('Provider identity/capabilities mismatch.');
  }
  evidence(
    permissions: readonly RuntimePermission[],
  ): RuntimeVerificationEvidence {
    return {
      releaseId: this.snapshot.releaseId,
      sourceDigest: this.snapshot.sourceDigest,
      role: this.snapshot.role,
      resources: this.snapshot.resources,
      protocols: RUNTIME_PROTOCOLS,
      cutoverEpoch: this.snapshot.cutoverEpoch,
      cutoverBasis: this.manifest.cutover.basis,
      migrations: this.migrations,
      permissions,
      historicalOutstanding: 0,
      incompatibleProcesses: 0,
      quotaOwnershipConflicts: 0,
      quotaSchemaReady: true,
      admissionImplementationReady: true,
      finalizerImplementationReady: true,
      ...(this.manifest.cutover.basis === 'DRAINED'
        ? { drainReceiptDigest: this.manifest.cutover.drainReceiptDigest }
        : {}),
    };
  }
}
