import { RUNTIME_PROFILES, type RuntimeProfile } from './runtime-contracts.js';
import { isAbsolute } from 'node:path';

const runtimeKeys = new Set([
  'RUNTIME_PROFILE',
  'RUNTIME_RELEASE_ID',
  'RUNTIME_LAUNCH_ID',
  'RUNTIME_SOURCE_DIGEST',
  'RUNTIME_MANIFEST_PATH',
  'RUNTIME_POSTGRES_RESOURCE_ID',
  'RUNTIME_REDIS_RESOURCE_ID',
  'RUNTIME_PROVIDER_RESOURCE_ID',
  'RUNTIME_CUTOVER_EPOCH',
  'RUNTIME_CUTOVER_AT',
]);
const applicationFlags = [
  'RUN_CODE_ADMISSION_ENABLED',
  'RUN_CODE_WORKER_ENABLED',
  'RUN_CODE_RECOVERY_ENABLED',
];
const integrationKeys = [
  'EXECUTION_INTEGRATION_PROFILE',
  'EXECUTION_INTEGRATION_POSTGRES_MARKER',
  'EXECUTION_INTEGRATION_REDIS_MARKER',
  'EXECUTION_INTEGRATION_MANIFEST_PATH',
  'EXECUTION_INTEGRATION_READINESS_DIR',
  'EXECUTION_INTEGRATION_LAUNCH_ID',
  'EXECUTION_INTEGRATION_REDIS_VERIFY_USERNAME',
  'EXECUTION_INTEGRATION_REDIS_VERIFY_PASSWORD',
];
const testOnlyKeys = [
  'SUBMISSION_QUOTA_SCHEMA_TESTS',
  'SUBMISSION_QUOTA_SCHEMA_DATABASE_URL',
  'RATE_LIMIT_TEST_REDIS_ISOLATED',
  'RATE_LIMIT_TEST_REDIS_URL',
  'REDIS_COMPATIBILITY_TEST_ISOLATED',
  'REDIS_COMPATIBILITY_TEST_URL',
];
export function runtimeFlag(value: unknown, key: string): boolean {
  if (
    value === undefined ||
    value === '' ||
    value === false ||
    value === 'false'
  )
    return false;
  if (value === true || value === 'true') return true;
  throw new Error(`Invalid ${key}.`);
}
export function validateRuntimeProfileSelection(
  input: Record<string, unknown>,
): RuntimeProfile {
  for (const key of Object.keys(input)) {
    if (key.startsWith('RUNTIME_') && !runtimeKeys.has(key))
      throw new Error(`Unsupported ${key}.`);
  }
  const profile =
    input.RUNTIME_PROFILE === undefined || input.RUNTIME_PROFILE === ''
      ? 'DISABLED'
      : input.RUNTIME_PROFILE;
  if (!RUNTIME_PROFILES.includes(profile as RuntimeProfile))
    throw new Error('Invalid RUNTIME_PROFILE.');
  for (const key of applicationFlags) runtimeFlag(input[key], key);
  const smoke = input.EXECUTION_SMOKE_POLICY_FILE;
  if (
    smoke !== undefined &&
    (typeof smoke !== 'string' ||
      !isAbsolute(smoke) ||
      profile !== 'PROTECTED_PRODUCTION' ||
      !/^[a-f0-9]{64}$/.test(String(input.EXECUTION_CONTROL_KEY ?? '')))
  )
    throw new Error('Invalid production smoke configuration.');
  if (
    smoke &&
    (!runtimeFlag(
      input.RUN_CODE_ADMISSION_ENABLED,
      'RUN_CODE_ADMISSION_ENABLED',
    ) ||
      !runtimeFlag(
        input.SUBMISSION_ADMISSION_ENABLED,
        'SUBMISSION_ADMISSION_ENABLED',
      ))
  )
    throw new Error(
      'Production smoke requires both explicit admission ceilings.',
    );
  if (
    input.NODE_ENV !== 'test' &&
    testOnlyKeys.some((key) => input[key] !== undefined && input[key] !== '')
  )
    throw new Error(
      'Isolated-test authorization configuration is forbidden in application runtimes.',
    );
  if (profile === 'DISABLED') {
    if (
      [...runtimeKeys].some(
        (key) =>
          key !== 'RUNTIME_PROFILE' &&
          input[key] !== undefined &&
          input[key] !== '',
      ) ||
      applicationFlags.some((key) => runtimeFlag(input[key], key))
    )
      throw new Error(
        'Runtime configuration requires an explicit protected profile.',
      );
    if (
      input.RUNTIME_PROFILE === 'DISABLED' &&
      (runtimeFlag(
        input.EXECUTION_PROTECTED_ENQUEUE_ENABLED,
        'EXECUTION_PROTECTED_ENQUEUE_ENABLED',
      ) ||
        runtimeFlag(
          input.EXECUTION_PROTECTED_INTEGRATION_ENABLED,
          'EXECUTION_PROTECTED_INTEGRATION_ENABLED',
        ))
    )
      throw new Error(
        'Disabled runtime profile conflicts with legacy integration authorization.',
      );
    return profile;
  }
  if (
    (profile === 'PROTECTED_LOCAL' && input.NODE_ENV !== 'development') ||
    (profile === 'PROTECTED_PRODUCTION' && input.NODE_ENV !== 'production')
  )
    throw new Error('Runtime profile and NODE_ENV disagree.');
  if (
    testOnlyKeys.some((key) => input[key] !== undefined && input[key] !== '') ||
    integrationKeys.some(
      (key) => input[key] !== undefined && input[key] !== '',
    ) ||
    runtimeFlag(
      input.EXECUTION_PROTECTED_ENQUEUE_ENABLED,
      'EXECUTION_PROTECTED_ENQUEUE_ENABLED',
    ) ||
    runtimeFlag(
      input.EXECUTION_PROTECTED_INTEGRATION_ENABLED,
      'EXECUTION_PROTECTED_INTEGRATION_ENABLED',
    ) ||
    runtimeFlag(input.SUBMISSION_LOCAL_ENABLED, 'SUBMISSION_LOCAL_ENABLED')
  )
    throw new Error(
      'Runtime profile conflicts with integration or test-only authorization.',
    );
  if (
    runtimeFlag(
      input.RUN_CODE_ADMISSION_ENABLED,
      'RUN_CODE_ADMISSION_ENABLED',
    ) ||
    runtimeFlag(
      input.SUBMISSION_ADMISSION_ENABLED,
      'SUBMISSION_ADMISSION_ENABLED',
    )
  )
    if (
      !(profile === 'PROTECTED_PRODUCTION' && smoke) &&
      (profile !== 'PROTECTED_LOCAL' ||
        !/^codecadence_local_[a-f0-9]{32}$/.test(String(input.DB_NAME ?? '')))
    )
      throw new Error(
        'Application admission requires a dedicated protected-local database; existing application resources remain closed.',
      );
  return profile as RuntimeProfile;
}

/** Temporary fail-closed bridge. This does not wire the new profiles into queues. */
export function assertExistingBootstrapAllowed(config: {
  NODE_ENV: string;
  RUNTIME_PROFILE?: RuntimeProfile;
  EXECUTION_PROTECTED_INTEGRATION_ENABLED: boolean;
  EXECUTION_PROTECTED_ENQUEUE_ENABLED: boolean;
}): void {
  if (config.RUNTIME_PROFILE && config.RUNTIME_PROFILE !== 'DISABLED')
    throw new Error(
      'Application runtime bootstrap integration is not implemented.',
    );
  if (
    config.NODE_ENV === 'production' ||
    (config.NODE_ENV !== 'test' &&
      !(
        config.NODE_ENV === 'development' &&
        config.EXECUTION_PROTECTED_INTEGRATION_ENABLED &&
        config.EXECUTION_PROTECTED_ENQUEUE_ENABLED
      ))
  )
    throw new Error(
      'Legacy application admission is disabled; verified runtime bootstrap is required.',
    );
}
