import { isAbsolute } from 'node:path';
import { validate, type EnvironmentVariables } from './env.validation.js';
import {
  ROLE_PERMISSIONS,
  RUNTIME_ROLES,
  type RuntimePolicy,
  type RuntimeProfile,
  type RuntimeResources,
  type RuntimeRole,
  type RuntimePermission,
} from './runtime-contracts.js';
import { runtimeFlag } from './runtime-profile.validation.js';

export function freezeRuntimeValue<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeRuntimeValue);
    Object.freeze(value);
  }
  return value;
}

export interface RuntimeConfiguration {
  readonly profile: RuntimeProfile;
  readonly role: RuntimeRole;
  readonly releaseId: string;
  readonly launchId: string;
  readonly sourceDigest: string;
  readonly manifestPath: string;
  readonly resources: RuntimeResources;
  readonly cutoverEpoch: string;
  readonly cutoverAt: string;
  readonly policy: RuntimePolicy;
  readonly permissions: readonly RuntimePermission[];
}
const snapshots = new WeakMap<
  RuntimeConfiguration,
  Readonly<EnvironmentVariables>
>();
const permissionFlags: Record<
  Exclude<RuntimePermission, 'SUBMIT_FINALIZE'>,
  string
> = {
  RUN_ADMIT: 'RUN_CODE_ADMISSION_ENABLED',
  SUBMIT_ADMIT: 'SUBMISSION_ADMISSION_ENABLED',
  RUN_PROCESS: 'RUN_CODE_WORKER_ENABLED',
  RUN_RECOVER: 'RUN_CODE_RECOVERY_ENABLED',
  SUBMIT_PROCESS: 'SUBMISSION_WORKER_ENABLED',
  SUBMIT_DISPATCH: 'SUBMISSION_DISPATCH_ENABLED',
  SUBMIT_RECOVER: 'SUBMISSION_RECONCILIATION_ENABLED',
};
export function runtimeEnvironment(
  snapshot: RuntimeConfiguration,
): Readonly<EnvironmentVariables> {
  const environment = snapshots.get(snapshot);
  if (!environment)
    throw new Error('Unrecognized runtime configuration snapshot.');
  return environment;
}

/** No implicit process.env access or dotenv loading. B.2 must supply this once to DI. */
export function createRuntimeConfiguration(
  environment: Record<string, unknown>,
  role: RuntimeRole,
  explicitFile?: Readonly<Record<string, string>>,
): RuntimeConfiguration {
  if (!RUNTIME_ROLES.includes(role)) throw new Error('Invalid runtime role.');
  if (
    explicitFile &&
    (environment.NODE_ENV === 'production' ||
      explicitFile.NODE_ENV === 'production')
  )
    throw new Error('Production runtime cannot load an environment file.');
  for (const [key, value] of Object.entries(explicitFile ?? {})) {
    if (environment[key] !== undefined && String(environment[key]) !== value)
      throw new Error(`Conflicting environment sources for ${key}.`);
  }
  const merged = { ...explicitFile, ...environment };
  // Prevent mutable objects or surprising coercion from entering the snapshot.
  if (
    Object.values(merged).some(
      (value) =>
        value !== undefined &&
        !['string', 'number', 'boolean'].includes(typeof value),
    )
  )
    throw new Error('Invalid runtime environment value.');
  const config = validate(merged);
  const protectedProfile = config.RUNTIME_PROFILE !== 'DISABLED';
  const required = (key: string): string => {
    const value = config[key];
    if (
      typeof value !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value)
    )
      throw new Error(`Invalid ${key}.`);
    return value;
  };
  const permissions = (
    Object.entries(permissionFlags) as [RuntimePermission, string][]
  )
    .filter(([, key]) => runtimeFlag(config[key], key))
    .map(([permission]) => permission);
  if (
    (role === 'API' && permissions.includes('SUBMIT_RECOVER')) ||
    (role === 'SUBMISSION_WORKER' && permissions.includes('SUBMIT_PROCESS'))
  )
    permissions.push('SUBMIT_FINALIZE');
  if (!protectedProfile && permissions.length)
    throw new Error('Disabled runtime cannot request capabilities.');
  if (
    permissions.some(
      (permission) => !ROLE_PERMISSIONS[role].includes(permission),
    )
  )
    throw new Error(
      'Configured capability does not belong to this process role.',
    );
  if (protectedProfile) {
    if (
      config.EXECUTION_RATE_LIMIT_DAILY_QUOTA !== 10 ||
      config.EXECUTION_RATE_LIMIT_COOLDOWN_SECONDS !== 5 ||
      config.EXECUTION_RATE_LIMIT_CONCURRENT_EXECUTIONS !== 3
    )
      throw new Error('Protected Run Code policy mismatch.');
    if (
      config.RUNTIME_PROFILE === 'PROTECTED_LOCAL' &&
      ![
        config.DB_HOST,
        config.EXECUTION_REDIS_HOST,
        new URL(config.JUDGE0_URL).hostname,
      ].every((host) =>
        ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host),
      )
    )
      throw new Error('Protected local resources must use loopback endpoints.');
    if (
      new URL(config.JUDGE0_URL).username ||
      new URL(config.JUDGE0_URL).password
    )
      throw new Error('Provider credentials must not be embedded in its URL.');
    if (
      merged.DATABASE_URL ||
      merged.PGHOST ||
      merged.PGPORT ||
      merged.PGDATABASE ||
      merged.PGUSER ||
      merged.PGPASSWORD ||
      merged.PGOPTIONS ||
      merged.PGSSLMODE ||
      merged.PGAPPNAME ||
      merged.PGCONNECT_TIMEOUT ||
      merged.PGCLIENTENCODING ||
      merged.REDIS_URL
    )
      throw new Error('Conflicting alternate resource configuration.');
    if (
      typeof config.RUNTIME_MANIFEST_PATH !== 'string' ||
      !isAbsolute(config.RUNTIME_MANIFEST_PATH)
    )
      throw new Error('RUNTIME_MANIFEST_PATH must be absolute.');
    if (
      typeof config.RUNTIME_SOURCE_DIGEST !== 'string' ||
      !/^[a-f0-9]{64}$/.test(config.RUNTIME_SOURCE_DIGEST)
    )
      throw new Error('Invalid RUNTIME_SOURCE_DIGEST.');
    if (
      typeof config.RUNTIME_CUTOVER_AT !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/.test(config.RUNTIME_CUTOVER_AT) ||
      !Number.isFinite(Date.parse(config.RUNTIME_CUTOVER_AT)) ||
      new Date(config.RUNTIME_CUTOVER_AT).toISOString() !==
        config.RUNTIME_CUTOVER_AT
    )
      throw new Error('RUNTIME_CUTOVER_AT must be an exact UTC-day boundary.');
  }
  const snapshot: RuntimeConfiguration = freezeRuntimeValue({
    profile: config.RUNTIME_PROFILE,
    role,
    releaseId: protectedProfile ? required('RUNTIME_RELEASE_ID') : '',
    launchId: protectedProfile ? required('RUNTIME_LAUNCH_ID') : '',
    sourceDigest: protectedProfile ? String(config.RUNTIME_SOURCE_DIGEST) : '',
    manifestPath: protectedProfile ? String(config.RUNTIME_MANIFEST_PATH) : '',
    resources: {
      postgres: protectedProfile
        ? required('RUNTIME_POSTGRES_RESOURCE_ID')
        : '',
      redis: protectedProfile ? required('RUNTIME_REDIS_RESOURCE_ID') : '',
      provider: protectedProfile
        ? required('RUNTIME_PROVIDER_RESOURCE_ID')
        : '',
    },
    cutoverEpoch: protectedProfile ? required('RUNTIME_CUTOVER_EPOCH') : '',
    cutoverAt: protectedProfile ? String(config.RUNTIME_CUTOVER_AT) : '',
    policy: {
      run: {
        dailyQuota: 10,
        hourlyQuota: config.EXECUTION_RATE_LIMIT_HOURLY_QUOTA,
        cooldownSeconds: 5,
        maxOutstanding: 3,
      },
      submit: {
        dailyQuota: 10,
        cooldownSeconds: 5,
        maxOutstanding: 1,
        hourlyCounter: false,
      },
    },
    permissions,
  });
  snapshots.set(snapshot, freezeRuntimeValue(config));
  return snapshot;
}
