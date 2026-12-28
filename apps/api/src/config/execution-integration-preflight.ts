import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  assertAppliedMigrations,
  assertMigrationAgreement,
  loadMigrationCatalog,
} from '../../database/migration-registry.js';

import { createRequire } from 'node:module';

import { validate, type EnvironmentVariables } from './env.validation.js';
import { assertExistingBootstrapAllowed } from './runtime-profile.validation.js';
import type {
  ExecutionIntegrationManifest,
  ExecutionStartupAuthorization,
} from './execution-activation.policy.js';
import { EXECUTION_QUEUE_NAME } from '../judging/execution/execution.queue.js';

const require = createRequire(import.meta.url);
const PgClient = require('pg').Client as new (
  options: Record<string, unknown>,
) => {
  connect(): Promise<void>;
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
  end(): Promise<void>;
};
const Redis = require('ioredis') as new (options: Record<string, unknown>) => {
  connect(): Promise<void>;
  ping(): Promise<string>;
  get(key: string): Promise<string | null>;
  info(section?: string): Promise<string>;
  quit(): Promise<string>;
  disconnect(): void;
};

export const STAGE41_PROFILE = 'stage4_1' as const;
export const STAGE41_DATABASE = 'codecadence_stage4_1' as const;
export const STAGE41_REDIS_PORT = 16380;
export const STAGE41_DATABASE_PORT = 15432;

function createVerifiedIntegrationAuthorization(
  manifest: ExecutionIntegrationManifest,
): ExecutionStartupAuthorization {
  return Object.freeze({
    mode: 'PROTECTED_INTEGRATION_VERIFIED' as const,
    manifest: Object.freeze(manifest),
  });
}

export function markerSha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export async function discoverMigrationNames(): Promise<string[]> {
  return (await loadMigrationCatalog()).map(({ name }) => name);
}

export function assertManifestMigrations(
  manifest: ExecutionIntegrationManifest,
  expected: readonly string[],
): void {
  assertMigrationAgreement(expected, manifest.database?.migrations);
}

function assertStage41Config(config: EnvironmentVariables): void {
  if (
    config.DB_HOST !== '127.0.0.1' ||
    config.DB_PORT !== STAGE41_DATABASE_PORT ||
    config.DB_NAME !== STAGE41_DATABASE ||
    config.EXECUTION_REDIS_HOST !== '127.0.0.1' ||
    config.EXECUTION_REDIS_PORT !== STAGE41_REDIS_PORT ||
    config.EXECUTION_REDIS_TLS ||
    config.JUDGE0_URL !== 'http://127.0.0.1:2358'
  ) {
    throw new Error(
      'Stage 4.1 resource allocation does not match the approved profile.',
    );
  }
}

function assertManifestConfiguration(
  config: EnvironmentVariables,
  manifest: ExecutionIntegrationManifest,
): void {
  if (
    manifest.version !== 1 ||
    manifest.profile !== STAGE41_PROFILE ||
    manifest.activationMode !== 'PROTECTED_INTEGRATION_VERIFIED' ||
    manifest.queueName !== EXECUTION_QUEUE_NAME ||
    manifest.providerUrl !== config.JUDGE0_URL ||
    manifest.database.host !== config.DB_HOST ||
    manifest.database.clientPort !== config.DB_PORT ||
    manifest.database.name !== config.DB_NAME ||
    manifest.database.username !== config.DB_USERNAME ||
    manifest.database.markerSha256 !==
      markerSha256(config.EXECUTION_INTEGRATION_POSTGRES_MARKER) ||
    manifest.redis.host !== config.EXECUTION_REDIS_HOST ||
    manifest.redis.clientPort !== config.EXECUTION_REDIS_PORT ||
    manifest.redis.username !== config.EXECUTION_REDIS_USERNAME ||
    manifest.redis.markerSha256 !==
      markerSha256(config.EXECUTION_INTEGRATION_REDIS_MARKER) ||
    manifest.rateLimit.cooldownSeconds !==
      config.EXECUTION_RATE_LIMIT_COOLDOWN_SECONDS ||
    manifest.rateLimit.hourlyQuota !==
      config.EXECUTION_RATE_LIMIT_HOURLY_QUOTA ||
    manifest.rateLimit.dailyQuota !== config.EXECUTION_RATE_LIMIT_DAILY_QUOTA ||
    manifest.rateLimit.concurrentExecutions !==
      config.EXECUTION_RATE_LIMIT_CONCURRENT_EXECUTIONS ||
    manifest.execution.queueConcurrency !==
      config.EXECUTION_QUEUE_CONCURRENCY ||
    manifest.execution.maxAttempts !== config.EXECUTION_MAX_ATTEMPTS ||
    manifest.execution.backoffMs !== config.EXECUTION_BACKOFF_MS ||
    manifest.execution.defaultCpuTimeSeconds !==
      config.EXECUTION_DEFAULT_CPU_TIME_SECONDS ||
    manifest.execution.defaultWallTimeSeconds !==
      config.EXECUTION_DEFAULT_WALL_TIME_SECONDS ||
    manifest.execution.defaultMemoryKb !== config.EXECUTION_DEFAULT_MEMORY_KB ||
    manifest.execution.reconciliationIntervalMs !==
      config.EXECUTION_RECONCILIATION_INTERVAL_MS ||
    manifest.execution.reconciliationBatchSize !==
      config.EXECUTION_RECONCILIATION_BATCH_SIZE ||
    manifest.execution.reconciliationConcurrency !==
      config.EXECUTION_RECONCILIATION_CONCURRENCY ||
    manifest.execution.reconciliationStaleMs !==
      config.EXECUTION_RECONCILIATION_STALE_MS
  ) {
    throw new Error(
      'Stage 4.1 integration manifest does not match runtime configuration.',
    );
  }
  if (manifest.database.serverPort !== 5432) {
    throw new Error(
      'Stage 4.1 PostgreSQL server port must be 5432 behind host mapping.',
    );
  }
}

async function loadManifest(
  path: string,
): Promise<ExecutionIntegrationManifest> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error('Stage 4.1 integration manifest could not be read.');
  }
  if (!parsed || typeof parsed !== 'object')
    throw new Error('Stage 4.1 integration manifest is invalid.');
  return parsed as ExecutionIntegrationManifest;
}

interface PostgresVerification {
  database: string;
  role: string;
  serverPort: number;
  markerSha256: string;
  tableOwner: string;
  canInsert: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  migrations: string[];
}

interface RedisVerification {
  markerSha256: string;
  serverInfo: string;
}

export async function verifyPostgresResource(
  config: EnvironmentVariables,
): Promise<PostgresVerification> {
  const client = new PgClient({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USERNAME,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 3_000,
  });
  try {
    await client.connect();
    const identity = await client.query<{
      database: string;
      role: string;
      server_port: number;
      marker_sha256: string;
      table_owner: string;
      can_insert: boolean;
      can_update: boolean;
      can_delete: boolean;
    }>(
      `SELECT current_database() AS database,
              current_user AS role,
              inet_server_port() AS server_port,
              marker_sha256,
              pg_get_userbyid(c.relowner) AS table_owner,
              has_table_privilege(current_user, 'public.stage4_1_resource_identity', 'INSERT') AS can_insert,
              has_table_privilege(current_user, 'public.stage4_1_resource_identity', 'UPDATE') AS can_update,
              has_table_privilege(current_user, 'public.stage4_1_resource_identity', 'DELETE') AS can_delete
       FROM public.stage4_1_resource_identity identity
       JOIN pg_class c ON c.oid = 'public.stage4_1_resource_identity'::regclass
       WHERE identity.profile = 'stage4_1'`,
    );
    const row = identity.rows[0];
    if (!row)
      throw new Error('Stage 4.1 PostgreSQL identity marker is missing.');
    if (
      row.database !== STAGE41_DATABASE ||
      row.role !== config.DB_USERNAME ||
      row.server_port !== 5432 ||
      row.marker_sha256 !==
        markerSha256(config.EXECUTION_INTEGRATION_POSTGRES_MARKER) ||
      row.table_owner === row.role ||
      row.can_insert ||
      row.can_update ||
      row.can_delete
    ) {
      throw new Error(
        'Stage 4.1 PostgreSQL identity or marker permissions are invalid.',
      );
    }
    const migrations = await client.query<{
      name: string;
      timestamp: string | number;
    }>('SELECT name, timestamp FROM public.migrations ORDER BY timestamp, id');
    const expectedMigrations = await discoverMigrationNames();
    const names = assertAppliedMigrations(expectedMigrations, migrations.rows);
    return {
      database: row.database,
      role: row.role,
      serverPort: row.server_port,
      markerSha256: row.marker_sha256,
      tableOwner: row.table_owner,
      canInsert: row.can_insert,
      canUpdate: row.can_update,
      canDelete: row.can_delete,
      migrations: names,
    };
  } finally {
    await client.end().catch(() => undefined);
  }
}

export async function verifyRedisResource(
  config: EnvironmentVariables,
): Promise<RedisVerification> {
  const runtimeRedis = new Redis({
    host: config.EXECUTION_REDIS_HOST,
    port: config.EXECUTION_REDIS_PORT,
    username: config.EXECUTION_REDIS_USERNAME || undefined,
    password: config.EXECUTION_REDIS_PASSWORD || undefined,
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 3_000,
    commandTimeout: 3_000,
    maxRetriesPerRequest: 0,
    disableClientInfo: true,
  });
  const verifierRedis = new Redis({
    host: config.EXECUTION_REDIS_HOST,
    port: config.EXECUTION_REDIS_PORT,
    username: config.EXECUTION_INTEGRATION_REDIS_VERIFY_USERNAME,
    password: config.EXECUTION_INTEGRATION_REDIS_VERIFY_PASSWORD,
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 3_000,
    commandTimeout: 3_000,
    maxRetriesPerRequest: 0,
    disableClientInfo: true,
  });
  try {
    await runtimeRedis.connect();
    if ((await runtimeRedis.ping()) !== 'PONG')
      throw new Error('Stage 4.1 runtime Redis authentication failed.');
    await verifierRedis.connect();
    const value = await verifierRedis.get(
      'codecadence:stage4_1:resource-identity',
    );
    const serverInfo = await verifierRedis.info('server');
    if (value !== markerSha256(config.EXECUTION_INTEGRATION_REDIS_MARKER)) {
      throw new Error('Stage 4.1 Redis identity marker is missing or invalid.');
    }
    return { markerSha256: value, serverInfo };
  } finally {
    await runtimeRedis.quit().catch(() => runtimeRedis.disconnect());
    await verifierRedis.quit().catch(() => verifierRedis.disconnect());
  }
}

export async function verifyPostgresRuntimeIdentity(
  dataSource: { query<T = Record<string, unknown>>(sql: string): Promise<T[]> },
  config: EnvironmentVariables,
): Promise<void> {
  const rows = await dataSource.query<{
    database: string;
    role: string;
    serverPort: number;
    markerSha256: string;
    tableOwner: string;
    canInsert: boolean;
    canUpdate: boolean;
    canDelete: boolean;
  }>(
    `SELECT current_database() AS "database",
            current_user AS "role",
            inet_server_port() AS "serverPort",
            identity.marker_sha256 AS "markerSha256",
            pg_get_userbyid(c.relowner) AS "tableOwner",
            has_table_privilege(current_user, 'public.stage4_1_resource_identity', 'INSERT') AS "canInsert",
            has_table_privilege(current_user, 'public.stage4_1_resource_identity', 'UPDATE') AS "canUpdate",
            has_table_privilege(current_user, 'public.stage4_1_resource_identity', 'DELETE') AS "canDelete"
     FROM public.stage4_1_resource_identity identity
     JOIN pg_class c ON c.oid = 'public.stage4_1_resource_identity'::regclass
     WHERE identity.profile = 'stage4_1'`,
  );
  const row = rows[0];
  if (
    !row ||
    row.database !== STAGE41_DATABASE ||
    row.role !== config.DB_USERNAME ||
    row.serverPort !== 5432 ||
    row.markerSha256 !==
      markerSha256(config.EXECUTION_INTEGRATION_POSTGRES_MARKER) ||
    row.tableOwner === row.role ||
    row.canInsert ||
    row.canUpdate ||
    row.canDelete
  ) {
    throw new Error(
      'Runtime PostgreSQL connection does not match verified Stage 4.1 identity.',
    );
  }
  const expected = await discoverMigrationNames();
  const receipts = await dataSource.query<{
    name: string;
    timestamp: string | number;
  }>('SELECT name, timestamp FROM public.migrations ORDER BY timestamp, id');
  assertAppliedMigrations(expected, receipts);
}

export async function verifyProtectedRuntimeResources(
  dataSource: { query<T = Record<string, unknown>>(sql: string): Promise<T[]> },
  config: EnvironmentVariables,
): Promise<void> {
  await verifyPostgresRuntimeIdentity(dataSource, config);
  await verifyRedisResource(config);
}

export async function runExecutionStartupPreflight(
  env: Record<string, unknown> = process.env,
): Promise<ExecutionStartupAuthorization> {
  const config = validate(env);
  assertExistingBootstrapAllowed(config);
  if (!config.EXECUTION_PROTECTED_INTEGRATION_ENABLED) {
    return config.EXECUTION_PROTECTED_ENQUEUE_ENABLED
      ? { mode: 'PROTECTED_TEST' }
      : { mode: 'LEGACY' };
  }
  assertStage41Config(config);
  const manifest = await loadManifest(
    config.EXECUTION_INTEGRATION_MANIFEST_PATH,
  );
  assertManifestMigrations(manifest, await discoverMigrationNames());
  assertManifestConfiguration(config, manifest);
  await verifyPostgresResource(config);
  await verifyRedisResource(config);
  return createVerifiedIntegrationAuthorization(manifest);
}
