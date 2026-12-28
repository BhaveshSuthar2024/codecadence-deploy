import { deriveSubmissionWallTime } from '../judging/submissions/submission-output-policy.js';
import {
  runtimeFlag,
  validateRuntimeProfileSelection,
} from './runtime-profile.validation.js';
import type { RuntimeProfile } from './runtime-contracts.js';
import { createSubmissionWorkerConfig } from '../judging/submissions/submission-worker.config.js';
import { createSubmissionWorkerRuntimeConfig } from '../judging/submissions/submission-worker-runtime.config.js';
import { createSubmissionReconciliationConfig } from '../judging/submissions/submission-reconciliation.config.js';
import { selectSubmissionBudgetProfile } from '../judging/submissions/submission-processing-budget.js';

export interface EnvironmentVariables {
  [key: string]: unknown;

  NODE_ENV: 'development' | 'production' | 'test';
  RUNTIME_PROFILE: RuntimeProfile;
  RUN_CODE_ADMISSION_ENABLED: boolean;
  RUN_CODE_WORKER_ENABLED: boolean;
  RUN_CODE_RECOVERY_ENABLED: boolean;
  PORT: number;

  DB_HOST: string;
  DB_PORT: number;
  DB_USERNAME: string;
  DB_PASSWORD: string;
  DB_NAME: string;
  DB_TLS_MODE: 'DISABLED' | 'VERIFY_FULL';

  EXECUTION_REDIS_HOST: string;
  EXECUTION_REDIS_TLS: boolean;
  EXECUTION_REDIS_TLS_SERVERNAME: string;
  EXECUTION_REDIS_TLS_CA_PEM: string;
  EXECUTION_CONTROL_KEY: string;
  EXECUTION_REDIS_PORT: number;
  EXECUTION_REDIS_USERNAME: string;
  EXECUTION_REDIS_PASSWORD: string;
  EXECUTION_INTEGRATION_REDIS_VERIFY_USERNAME: string;
  EXECUTION_INTEGRATION_REDIS_VERIFY_PASSWORD: string;
  EXECUTION_QUEUE_CONCURRENCY: number;
  EXECUTION_MAX_ATTEMPTS: number;
  EXECUTION_BACKOFF_MS: number;
  EXECUTION_DEFAULT_CPU_TIME_SECONDS: number;
  EXECUTION_DEFAULT_WALL_TIME_SECONDS: number;
  EXECUTION_DEFAULT_MEMORY_KB: number;
  EXECUTION_RATE_LIMIT_COOLDOWN_SECONDS: number;
  EXECUTION_RATE_LIMIT_HOURLY_QUOTA: number;
  EXECUTION_RATE_LIMIT_DAILY_QUOTA: number;
  EXECUTION_RATE_LIMIT_CONCURRENT_EXECUTIONS: number;
  EXECUTION_PROTECTED_ENQUEUE_ENABLED: boolean;
  EXECUTION_PROTECTED_INTEGRATION_ENABLED: boolean;
  EXECUTION_INTEGRATION_PROFILE: string;
  EXECUTION_INTEGRATION_POSTGRES_MARKER: string;
  EXECUTION_INTEGRATION_REDIS_MARKER: string;
  EXECUTION_INTEGRATION_MANIFEST_PATH: string;
  EXECUTION_INTEGRATION_READINESS_DIR: string;
  EXECUTION_INTEGRATION_LAUNCH_ID: string;
  EXECUTION_RECONCILIATION_INTERVAL_MS: number;
  EXECUTION_RECONCILIATION_BATCH_SIZE: number;
  EXECUTION_RECONCILIATION_CONCURRENCY: number;
  EXECUTION_RECONCILIATION_STALE_MS: number;

  JUDGE0_URL: string;
  JUDGE0_AUTH_TOKEN: string;
  JUDGE0_REQUEST_TIMEOUT_MS: number;
  JUDGE0_POLL_INTERVAL_MS: number;
  JUDGE0_POLL_TIMEOUT_MS: number;

  SUBMISSION_ADMISSION_ENABLED: boolean;
  SUBMISSION_MAX_SOURCE_CODE_BYTES: number;
  SUBMISSION_MAX_TEST_CASES: number;
  SUBMISSION_MAX_SNAPSHOT_BYTES: number;
  SUBMISSION_MAX_PROCESSING_DURATION_MS: number;
  SUBMISSION_MIN_CPU_TIME_MS: number;
  SUBMISSION_MAX_CPU_TIME_MS: number;
  SUBMISSION_MIN_WALL_TIME_MS: number;
  SUBMISSION_MAX_WALL_TIME_MS: number;
  SUBMISSION_MIN_MEMORY_MB: number;
  SUBMISSION_MAX_MEMORY_MB: number;
}

export function validate(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const runtimeProfile = validateRuntimeProfileSelection({
    ...config,
    NODE_ENV: config.NODE_ENV ?? 'development',
  });
  const requiredString = (key: string): string => {
    const value = config[key];

    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`${key} must be a non-empty string.`);
    }

    return value;
  };

  const parsePort = (key: string, fallback?: number): number => {
    const value = config[key];

    if ((value === undefined || value === '') && fallback !== undefined) {
      return fallback;
    }

    const port = Number(value);

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`${key} must be a valid port number.`);
    }

    return port;
  };

  const optionalString = (key: string, fallback = ''): string => {
    const value = config[key];

    if (value === undefined || value === '') {
      return fallback;
    }

    if (typeof value !== 'string') {
      throw new Error(`${key} must be a string.`);
    }

    return value;
  };

  const parseInteger = (
    key: string,
    fallback: number,
    minimum: number,
    maximum: number,
  ): number => {
    const value = config[key];
    const number =
      value === undefined || value === '' ? fallback : Number(value);

    if (!Number.isInteger(number) || number < minimum || number > maximum) {
      throw new Error(
        `${key} must be an integer between ${minimum} and ${maximum}.`,
      );
    }

    return number;
  };

  const parsePositiveNumber = (
    key: string,
    fallback: number,
    minimum: number,
    maximum: number,
  ): number => {
    const value = config[key];
    const number =
      value === undefined || value === '' ? fallback : Number(value);

    if (!Number.isFinite(number) || number < minimum || number > maximum) {
      throw new Error(`${key} must be between ${minimum} and ${maximum}.`);
    }

    return number;
  };

  const parseBoolean = (key: string, fallback: boolean): boolean => {
    const value = config[key];

    if (value === undefined || value === '') return fallback;
    if (value === true || value === false) return value;
    if (value === 'true') return true;
    if (value === 'false') return false;

    throw new Error(`${key} must be true or false.`);
  };

  const nodeEnv = config.NODE_ENV ?? 'development';

  if (
    nodeEnv !== 'development' &&
    nodeEnv !== 'production' &&
    nodeEnv !== 'test'
  ) {
    throw new Error('NODE_ENV must be development, production, or test.');
  }

  const protectedEnqueue = optionalString(
    'EXECUTION_PROTECTED_ENQUEUE_ENABLED',
    'false',
  );
  if (protectedEnqueue !== 'true' && protectedEnqueue !== 'false') {
    throw new Error(
      'EXECUTION_PROTECTED_ENQUEUE_ENABLED must be true or false.',
    );
  }
  const protectedIntegration = optionalString(
    'EXECUTION_PROTECTED_INTEGRATION_ENABLED',
    'false',
  );
  if (protectedIntegration !== 'true' && protectedIntegration !== 'false') {
    throw new Error(
      'EXECUTION_PROTECTED_INTEGRATION_ENABLED must be true or false.',
    );
  }

  const integrationProfile = optionalString('EXECUTION_INTEGRATION_PROFILE');
  const postgresMarker = optionalString(
    'EXECUTION_INTEGRATION_POSTGRES_MARKER',
  );
  const redisMarker = optionalString('EXECUTION_INTEGRATION_REDIS_MARKER');
  const manifestPath = optionalString('EXECUTION_INTEGRATION_MANIFEST_PATH');
  const readinessDir = optionalString('EXECUTION_INTEGRATION_READINESS_DIR');
  const launchId = optionalString('EXECUTION_INTEGRATION_LAUNCH_ID');
  const hasIntegrationConfiguration = Boolean(
    integrationProfile || postgresMarker || redisMarker || manifestPath,
  );

  if (nodeEnv === 'test' && protectedIntegration === 'true') {
    throw new Error('Protected integration opt-in is not allowed in tests.');
  }
  if (nodeEnv === 'production' && protectedIntegration === 'true') {
    throw new Error('Protected integration is not allowed in production.');
  }
  if (nodeEnv === 'production' && protectedEnqueue === 'true') {
    throw new Error(
      'Protected enqueue can only be enabled in isolated Stage 2.3 tests or the authorized local integration profile.',
    );
  }
  if (
    protectedIntegration === 'true' &&
    (nodeEnv !== 'development' || protectedEnqueue !== 'true')
  ) {
    throw new Error(
      'Protected integration requires development mode and protected enqueue.',
    );
  }
  if (
    protectedEnqueue === 'true' &&
    nodeEnv === 'development' &&
    protectedIntegration !== 'true'
  ) {
    throw new Error(
      'Protected development enqueue requires explicit integration opt-in; otherwise protected enqueue is limited to isolated Stage 2.3 tests.',
    );
  }
  if (
    protectedIntegration === 'false' &&
    (hasIntegrationConfiguration || readinessDir || launchId)
  ) {
    throw new Error(
      'Integration-specific configuration is stale without integration opt-in.',
    );
  }
  if (protectedIntegration === 'true') {
    if (integrationProfile !== 'stage4_1')
      throw new Error('EXECUTION_INTEGRATION_PROFILE must be stage4_1.');
    if (
      !postgresMarker ||
      !redisMarker ||
      !manifestPath ||
      !readinessDir ||
      !launchId
    )
      throw new Error(
        'Integration markers and EXECUTION_INTEGRATION_MANIFEST_PATH are required.',
      );
  }

  const judge0Url = optionalString(
    'JUDGE0_URL',
    'http://127.0.0.1:2358',
  ).replace(/\/+$/, '');
  let parsedJudge0Url: URL;

  try {
    parsedJudge0Url = new URL(judge0Url);
  } catch {
    throw new Error('JUDGE0_URL must be a valid HTTP(S) URL.');
  }

  if (
    parsedJudge0Url.protocol !== 'http:' &&
    parsedJudge0Url.protocol !== 'https:'
  ) {
    throw new Error('JUDGE0_URL must use HTTP or HTTPS.');
  }

  const executionRedisPassword = optionalString('EXECUTION_REDIS_PASSWORD');
  const executionRedisUsername = optionalString('EXECUTION_REDIS_USERNAME');
  const redisVerifyUsername = optionalString(
    'EXECUTION_INTEGRATION_REDIS_VERIFY_USERNAME',
  );
  const redisVerifyPassword = optionalString(
    'EXECUTION_INTEGRATION_REDIS_VERIFY_PASSWORD',
  );
  const judge0AuthToken = optionalString('JUDGE0_AUTH_TOKEN');

  const executionConfigured =
    runtimeProfile !== 'DISABLED' ||
    protectedIntegration === 'true' ||
    protectedEnqueue === 'true' ||
    [
      'SUBMISSION_ADMISSION_ENABLED',
      'SUBMISSION_LOCAL_ENABLED',
      'SUBMISSION_WORKER_ENABLED',
      'SUBMISSION_DISPATCH_ENABLED',
      'SUBMISSION_RECONCILIATION_ENABLED',
    ].some((key) => runtimeFlag(config[key], key));
  if (
    nodeEnv === 'production' &&
    executionConfigured &&
    !executionRedisPassword
  ) {
    throw new Error('EXECUTION_REDIS_PASSWORD is required in production.');
  }
  if (
    protectedIntegration === 'true' &&
    (!executionRedisUsername ||
      !executionRedisPassword ||
      !redisVerifyUsername ||
      !redisVerifyPassword)
  ) {
    throw new Error(
      'Authenticated Redis username and password are required for Stage 4.1 integration.',
    );
  }

  if (nodeEnv === 'production' && executionConfigured && !judge0AuthToken) {
    throw new Error('JUDGE0_AUTH_TOKEN is required in production.');
  }

  const defaultCpuTime = parsePositiveNumber(
    'EXECUTION_DEFAULT_CPU_TIME_SECONDS',
    2,
    0.1,
    5,
  );
  const defaultWallTime = parsePositiveNumber(
    'EXECUTION_DEFAULT_WALL_TIME_SECONDS',
    5,
    1,
    10,
  );

  if (defaultWallTime < defaultCpuTime) {
    throw new Error(
      'EXECUTION_DEFAULT_WALL_TIME_SECONDS must be at least EXECUTION_DEFAULT_CPU_TIME_SECONDS.',
    );
  }

  const submissionAdmissionEnabled = parseBoolean(
    'SUBMISSION_ADMISSION_ENABLED',
    false,
  );
  const submissionCapabilityProfile = optionalString(
    'SUBMISSION_CAPABILITY_PROFILE',
  );
  selectSubmissionBudgetProfile(submissionCapabilityProfile);
  const submissionMaxSourceCodeBytes = parseInteger(
    'SUBMISSION_MAX_SOURCE_CODE_BYTES',
    256_000,
    1,
    16_777_216,
  );
  const submissionMaxTestCases = parseInteger(
    'SUBMISSION_MAX_TEST_CASES',
    50,
    1,
    1000,
  );
  const submissionMaxSnapshotBytes = parseInteger(
    'SUBMISSION_MAX_SNAPSHOT_BYTES',
    4_194_304,
    1,
    67_108_864,
  );
  const submissionMaxProcessingDurationMs = parseInteger(
    'SUBMISSION_MAX_PROCESSING_DURATION_MS',
    300_000,
    1_000,
    3_600_000,
  );
  const submissionMinCpuTimeMs = parseInteger(
    'SUBMISSION_MIN_CPU_TIME_MS',
    100,
    100,
    5000,
  );
  const submissionMaxCpuTimeMs = parseInteger(
    'SUBMISSION_MAX_CPU_TIME_MS',
    5000,
    100,
    5000,
  );
  const submissionMinWallTimeMs = parseInteger(
    'SUBMISSION_MIN_WALL_TIME_MS',
    1000,
    1000,
    10_000,
  );
  const submissionMaxWallTimeMs = parseInteger(
    'SUBMISSION_MAX_WALL_TIME_MS',
    10_000,
    1000,
    10_000,
  );
  const submissionMinMemoryMb = parseInteger(
    'SUBMISSION_MIN_MEMORY_MB',
    64,
    64,
    256,
  );
  const submissionMaxMemoryMb = parseInteger(
    'SUBMISSION_MAX_MEMORY_MB',
    256,
    64,
    256,
  );

  if (submissionMinCpuTimeMs > submissionMaxCpuTimeMs) {
    throw new Error(
      'SUBMISSION_MIN_CPU_TIME_MS must not exceed SUBMISSION_MAX_CPU_TIME_MS.',
    );
  }
  if (submissionMinWallTimeMs > submissionMaxWallTimeMs) {
    throw new Error(
      'SUBMISSION_MIN_WALL_TIME_MS must not exceed SUBMISSION_MAX_WALL_TIME_MS.',
    );
  }
  if (
    submissionMaxWallTimeMs <
    deriveSubmissionWallTime(submissionMaxCpuTimeMs, submissionMinWallTimeMs)
  ) {
    throw new Error(
      'SUBMISSION_MAX_WALL_TIME_MS must support derived wall time for SUBMISSION_MAX_CPU_TIME_MS.',
    );
  }
  if (submissionMinMemoryMb > submissionMaxMemoryMb) {
    throw new Error(
      'SUBMISSION_MIN_MEMORY_MB must not exceed SUBMISSION_MAX_MEMORY_MB.',
    );
  }

  createSubmissionWorkerConfig({
    get: (key, fallback) => config[key] ?? fallback,
  });
  createSubmissionReconciliationConfig({
    get: (key, fallback) => config[key] ?? fallback,
  });
  const submissionRuntime = createSubmissionWorkerRuntimeConfig(
    { get: (key, fallback) => config[key] ?? fallback },
    createSubmissionWorkerConfig({
      get: (key, fallback) => config[key] ?? fallback,
    }),
  );
  return {
    ...config,
    NODE_ENV: nodeEnv,
    RUNTIME_PROFILE: runtimeProfile,
    RUN_CODE_ADMISSION_ENABLED: runtimeFlag(
      config.RUN_CODE_ADMISSION_ENABLED,
      'RUN_CODE_ADMISSION_ENABLED',
    ),
    RUN_CODE_WORKER_ENABLED: runtimeFlag(
      config.RUN_CODE_WORKER_ENABLED,
      'RUN_CODE_WORKER_ENABLED',
    ),
    RUN_CODE_RECOVERY_ENABLED: runtimeFlag(
      config.RUN_CODE_RECOVERY_ENABLED,
      'RUN_CODE_RECOVERY_ENABLED',
    ),
    PORT: parsePort('PORT', 3001),

    DB_HOST: requiredString('DB_HOST'),
    DB_PORT: parsePort('DB_PORT', 5432),
    DB_USERNAME: requiredString('DB_USERNAME'),
    DB_PASSWORD: requiredString('DB_PASSWORD'),
    DB_NAME: requiredString('DB_NAME'),
    DB_TLS_MODE: (() => {
      const mode = optionalString('DB_TLS_MODE', 'DISABLED');
      if (mode !== 'DISABLED' && mode !== 'VERIFY_FULL')
        throw new Error('DB_TLS_MODE must be DISABLED or VERIFY_FULL.');
      return mode;
    })(),

    EXECUTION_REDIS_HOST: optionalString('EXECUTION_REDIS_HOST', '127.0.0.1'),
    EXECUTION_REDIS_TLS_SERVERNAME: optionalString(
      'EXECUTION_REDIS_TLS_SERVERNAME',
      '',
    ),
    EXECUTION_REDIS_TLS_CA_PEM: optionalString(
      'EXECUTION_REDIS_TLS_CA_PEM',
      '',
    ),
    EXECUTION_REDIS_TLS: runtimeFlag(
      config.EXECUTION_REDIS_TLS,
      'EXECUTION_REDIS_TLS',
    ),
    EXECUTION_CONTROL_KEY: (() => {
      const key = optionalString('EXECUTION_CONTROL_KEY', '');
      if (key && !/^[a-f0-9]{64}$/.test(key))
        throw new Error('Invalid execution control key.');
      return key;
    })(),
    EXECUTION_REDIS_PORT: parsePort('EXECUTION_REDIS_PORT', 6380),
    EXECUTION_REDIS_USERNAME: executionRedisUsername,
    EXECUTION_REDIS_PASSWORD: executionRedisPassword,
    EXECUTION_INTEGRATION_REDIS_VERIFY_USERNAME: redisVerifyUsername,
    EXECUTION_INTEGRATION_REDIS_VERIFY_PASSWORD: redisVerifyPassword,
    EXECUTION_QUEUE_CONCURRENCY: parseInteger(
      'EXECUTION_QUEUE_CONCURRENCY',
      2,
      1,
      32,
    ),
    EXECUTION_MAX_ATTEMPTS: parseInteger('EXECUTION_MAX_ATTEMPTS', 3, 1, 5),
    EXECUTION_BACKOFF_MS: parseInteger(
      'EXECUTION_BACKOFF_MS',
      1000,
      100,
      30000,
    ),
    EXECUTION_DEFAULT_CPU_TIME_SECONDS: defaultCpuTime,
    EXECUTION_DEFAULT_WALL_TIME_SECONDS: defaultWallTime,
    EXECUTION_DEFAULT_MEMORY_KB: parseInteger(
      'EXECUTION_DEFAULT_MEMORY_KB',
      131072,
      65536,
      262144,
    ),
    EXECUTION_RATE_LIMIT_COOLDOWN_SECONDS: parseInteger(
      'EXECUTION_RATE_LIMIT_COOLDOWN_SECONDS',
      5,
      1,
      3600,
    ),
    EXECUTION_RATE_LIMIT_HOURLY_QUOTA: parseInteger(
      'EXECUTION_RATE_LIMIT_HOURLY_QUOTA',
      100,
      1,
      1000000,
    ),
    EXECUTION_RATE_LIMIT_DAILY_QUOTA: parseInteger(
      'EXECUTION_RATE_LIMIT_DAILY_QUOTA',
      10,
      1,
      10000000,
    ),
    EXECUTION_RATE_LIMIT_CONCURRENT_EXECUTIONS: parseInteger(
      'EXECUTION_RATE_LIMIT_CONCURRENT_EXECUTIONS',
      3,
      1,
      1000,
    ),
    EXECUTION_PROTECTED_ENQUEUE_ENABLED: protectedEnqueue === 'true',
    EXECUTION_PROTECTED_INTEGRATION_ENABLED: protectedIntegration === 'true',
    EXECUTION_INTEGRATION_PROFILE: integrationProfile,
    EXECUTION_INTEGRATION_POSTGRES_MARKER: postgresMarker,
    EXECUTION_INTEGRATION_REDIS_MARKER: redisMarker,
    EXECUTION_INTEGRATION_MANIFEST_PATH: manifestPath,
    EXECUTION_INTEGRATION_READINESS_DIR: readinessDir,
    EXECUTION_INTEGRATION_LAUNCH_ID: launchId,
    EXECUTION_RECONCILIATION_INTERVAL_MS: parseInteger(
      'EXECUTION_RECONCILIATION_INTERVAL_MS',
      5000,
      1000,
      60000,
    ),
    EXECUTION_RECONCILIATION_BATCH_SIZE: parseInteger(
      'EXECUTION_RECONCILIATION_BATCH_SIZE',
      20,
      1,
      100,
    ),
    EXECUTION_RECONCILIATION_CONCURRENCY: parseInteger(
      'EXECUTION_RECONCILIATION_CONCURRENCY',
      2,
      1,
      8,
    ),
    EXECUTION_RECONCILIATION_STALE_MS: parseInteger(
      'EXECUTION_RECONCILIATION_STALE_MS',
      30000,
      15000,
      600000,
    ),

    JUDGE0_URL: judge0Url,
    JUDGE0_AUTH_TOKEN: judge0AuthToken,
    JUDGE0_REQUEST_TIMEOUT_MS: parseInteger(
      'JUDGE0_REQUEST_TIMEOUT_MS',
      5000,
      500,
      30000,
    ),
    JUDGE0_POLL_INTERVAL_MS: parseInteger(
      'JUDGE0_POLL_INTERVAL_MS',
      250,
      100,
      5000,
    ),
    JUDGE0_POLL_TIMEOUT_MS: parseInteger(
      'JUDGE0_POLL_TIMEOUT_MS',
      30000,
      1000,
      120000,
    ),

    SUBMISSION_ADMISSION_ENABLED: submissionAdmissionEnabled,
    SUBMISSION_CAPABILITY_PROFILE: submissionCapabilityProfile,
    SUBMISSION_LOCAL_ENABLED: parseBoolean('SUBMISSION_LOCAL_ENABLED', false),
    SUBMISSION_DISPATCH_ENABLED: parseBoolean(
      'SUBMISSION_DISPATCH_ENABLED',
      false,
    ),
    SUBMISSION_RECONCILIATION_ENABLED: parseBoolean(
      'SUBMISSION_RECONCILIATION_ENABLED',
      false,
    ),
    SUBMISSION_DISPATCH_INTERVAL_MS: parseInteger(
      'SUBMISSION_DISPATCH_INTERVAL_MS',
      1000,
      250,
      60000,
    ),
    SUBMISSION_RECONCILIATION_INTERVAL_MS: parseInteger(
      'SUBMISSION_RECONCILIATION_INTERVAL_MS',
      5000,
      250,
      60000,
    ),
    SUBMISSION_WORKER_ENABLED: submissionRuntime.enabled,
    SUBMISSION_WORKER_CONCURRENCY: submissionRuntime.concurrency,
    SUBMISSION_WORKER_SHUTDOWN_TIMEOUT_MS: submissionRuntime.shutdownTimeoutMs,
    SUBMISSION_WORKER_DATABASE_ACQUIRE_TIMEOUT_MS:
      submissionRuntime.databaseAcquireTimeoutMs,
    SUBMISSION_RECOVERY_BATCH_SIZE: parseInteger(
      'SUBMISSION_RECOVERY_BATCH_SIZE',
      20,
      1,
      100,
    ),
    SUBMISSION_RECOVERY_CONCURRENCY: parseInteger(
      'SUBMISSION_RECOVERY_CONCURRENCY',
      2,
      1,
      8,
    ),
    SUBMISSION_RECOVERY_LEASE_MS: parseInteger(
      'SUBMISSION_RECOVERY_LEASE_MS',
      60000,
      30000,
      300000,
    ),
    SUBMISSION_RECOVERY_RETRY_MS: parseInteger(
      'SUBMISSION_RECOVERY_RETRY_MS',
      1000,
      100,
      30000,
    ),
    SUBMISSION_RECOVERY_MAX_RETRY_MS: parseInteger(
      'SUBMISSION_RECOVERY_MAX_RETRY_MS',
      30000,
      1000,
      300000,
    ),
    SUBMISSION_WORKER_LEASE_MS: parseInteger(
      'SUBMISSION_WORKER_LEASE_MS',
      60000,
      15000,
      300000,
    ),
    SUBMISSION_WORKER_HEARTBEAT_MS: parseInteger(
      'SUBMISSION_WORKER_HEARTBEAT_MS',
      10000,
      1000,
      60000,
    ),
    SUBMISSION_WORKER_MAX_SESSIONS: parseInteger(
      'SUBMISSION_WORKER_MAX_SESSIONS',
      8,
      1,
      100,
    ),
    SUBMISSION_WORKER_TRANSACTION_ATTEMPTS: parseInteger(
      'SUBMISSION_WORKER_TRANSACTION_ATTEMPTS',
      3,
      1,
      5,
    ),
    SUBMISSION_WORKER_LOCK_TIMEOUT_MS: parseInteger(
      'SUBMISSION_WORKER_LOCK_TIMEOUT_MS',
      1000,
      100,
      5000,
    ),
    SUBMISSION_WORKER_STATEMENT_TIMEOUT_MS: parseInteger(
      'SUBMISSION_WORKER_STATEMENT_TIMEOUT_MS',
      3000,
      500,
      10000,
    ),
    SUBMISSION_DISPATCH_BATCH_SIZE: parseInteger(
      'SUBMISSION_DISPATCH_BATCH_SIZE',
      10,
      1,
      100,
    ),
    SUBMISSION_DISPATCH_CONCURRENCY: parseInteger(
      'SUBMISSION_DISPATCH_CONCURRENCY',
      2,
      1,
      8,
    ),
    SUBMISSION_DISPATCH_LEASE_MS: parseInteger(
      'SUBMISSION_DISPATCH_LEASE_MS',
      60000,
      45000,
      600000,
    ),
    SUBMISSION_DISPATCH_RETRY_MS: parseInteger(
      'SUBMISSION_DISPATCH_RETRY_MS',
      1000,
      100,
      30000,
    ),
    SUBMISSION_DISPATCH_MAX_RETRY_MS: parseInteger(
      'SUBMISSION_DISPATCH_MAX_RETRY_MS',
      30000,
      100,
      300000,
    ),
    SUBMISSION_DISPATCH_MAX_ATTEMPTS: parseInteger(
      'SUBMISSION_DISPATCH_MAX_ATTEMPTS',
      10,
      1,
      100,
    ),
    SUBMISSION_MAX_SOURCE_CODE_BYTES: submissionMaxSourceCodeBytes,
    SUBMISSION_MAX_TEST_CASES: submissionMaxTestCases,
    SUBMISSION_MAX_SNAPSHOT_BYTES: submissionMaxSnapshotBytes,
    SUBMISSION_MAX_PROCESSING_DURATION_MS: submissionMaxProcessingDurationMs,
    SUBMISSION_MIN_CPU_TIME_MS: submissionMinCpuTimeMs,
    SUBMISSION_MAX_CPU_TIME_MS: submissionMaxCpuTimeMs,
    SUBMISSION_MIN_WALL_TIME_MS: submissionMinWallTimeMs,
    SUBMISSION_MAX_WALL_TIME_MS: submissionMaxWallTimeMs,
    SUBMISSION_MIN_MEMORY_MB: submissionMinMemoryMb,
    SUBMISSION_MAX_MEMORY_MB: submissionMaxMemoryMb,
  };
}
