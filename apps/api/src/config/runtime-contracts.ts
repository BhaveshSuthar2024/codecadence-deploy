export const RUNTIME_PROFILES = [
  'DISABLED',
  'PROTECTED_LOCAL',
  'PROTECTED_PRODUCTION',
] as const;
export type RuntimeProfile = (typeof RUNTIME_PROFILES)[number];
export const RUNTIME_STATES = [
  'DISABLED',
  'VERIFYING',
  'RECOVERY_ONLY',
  'ARMED',
  'ACTIVE_PROTECTED',
  'DEGRADED_CLOSED',
] as const;
export type RuntimeState = (typeof RUNTIME_STATES)[number];
export const RUNTIME_ROLES = [
  'API',
  'RUN_WORKER',
  'SUBMISSION_WORKER',
] as const;
export type RuntimeRole = (typeof RUNTIME_ROLES)[number];
export const RUNTIME_PERMISSIONS = [
  'RUN_ADMIT',
  'SUBMIT_ADMIT',
  'RUN_PROCESS',
  'RUN_RECOVER',
  'SUBMIT_PROCESS',
  'SUBMIT_DISPATCH',
  'SUBMIT_RECOVER',
  'SUBMIT_FINALIZE',
] as const;
export type RuntimePermission = (typeof RUNTIME_PERMISSIONS)[number];
export type RuntimePurpose = 'ADMISSION' | 'PROCESSING' | 'RECOVERY';
export const RUNTIME_PROTOCOLS = Object.freeze({
  run: 'RUN_CODE_REDIS_RESERVATION_V1',
  submit: 'SUBMIT_POSTGRES_QUOTA_V1',
  finalization: 'SUBMIT_ATOMIC_FINALIZATION_V1',
} as const);
export const ROLE_PERMISSIONS: Readonly<
  Record<RuntimeRole, readonly RuntimePermission[]>
> = Object.freeze({
  API: Object.freeze([
    'RUN_ADMIT',
    'SUBMIT_ADMIT',
    'RUN_RECOVER',
    'SUBMIT_DISPATCH',
    'SUBMIT_RECOVER',
    'SUBMIT_FINALIZE',
  ] as const),
  RUN_WORKER: Object.freeze(['RUN_PROCESS'] as const),
  SUBMISSION_WORKER: Object.freeze([
    'SUBMIT_PROCESS',
    'SUBMIT_FINALIZE',
  ] as const),
});
export function runtimePurpose(permission: RuntimePermission): RuntimePurpose {
  return permission.endsWith('_ADMIT')
    ? 'ADMISSION'
    : permission.endsWith('_RECOVER') || permission === 'SUBMIT_FINALIZE'
      ? 'RECOVERY'
      : 'PROCESSING';
}
export interface RuntimeResources {
  readonly postgres: string;
  readonly redis: string;
  readonly provider: string;
}
export type RuntimeRedisTransport =
  | { readonly protocol: 'REDIS_TCP_V1' }
  | {
      readonly protocol: 'REDIS_TLS_V1';
      readonly servername: string;
      readonly rejectUnauthorized: true;
      readonly minVersion: 'TLSv1.2';
      readonly caSha256?: string;
    };
export interface RuntimePolicy {
  readonly run: {
    readonly dailyQuota: 10;
    readonly hourlyQuota: number;
    readonly cooldownSeconds: 5;
    readonly maxOutstanding: 3;
  };
  readonly submit: {
    readonly dailyQuota: 10;
    readonly cooldownSeconds: 5;
    readonly maxOutstanding: 1;
    readonly hourlyCounter: false;
  };
}
/** Declarative input only. A manifest is never an authorization capability. */
export interface RuntimeManifest {
  readonly version: 2;
  /** Opt-in API smoke policy digest; private policy/account/peer keys are never public. */
  readonly operatorSmokePolicySha256?: string;
  readonly operatorSmokeSchemaSha256?: string;
  readonly profile: Exclude<RuntimeProfile, 'DISABLED'>;
  readonly role: RuntimeRole;
  readonly releaseId: string;
  readonly sourceDigest: string;
  readonly resources: RuntimeResources;
  readonly protocols: typeof RUNTIME_PROTOCOLS;
  readonly migrations: readonly string[];
  readonly permissions: readonly RuntimePermission[];
  readonly policy: RuntimePolicy;
  /** Required by application bootstrap; absent only in older offline contract fixtures. */
  readonly verification?: {
    readonly controlDefinitionsDigest?: string;
    readonly postgres: {
      readonly systemIdentifier: string;
      readonly databaseOid: string;
      readonly serverAddress: string;
      readonly serverPort: number;
      readonly receiptReaderDefinitionSha256?: string;
    };
    readonly redis: {
      /** Mandatory for TLS; absent legacy manifests authorize plaintext only. */
      readonly transport?: RuntimeRedisTransport;
      readonly runId: string;
      readonly database: number;
      readonly markerKey: 'codecadence:runtime:resource-identity';
    };
    readonly provider: {
      readonly version: string;
      readonly configurationDigest: string;
    };
    readonly constraints: readonly {
      readonly table: string;
      readonly name: string;
      readonly definitionSha256: string;
      readonly kind?: 'CONSTRAINT' | 'INDEX' | 'TRIGGER' | 'FUNCTION';
    }[];
    readonly files: readonly {
      readonly path: string;
      readonly sha256: string;
    }[];
  };
  readonly cutover: {
    readonly epoch: string;
    readonly notBefore: string;
    readonly basis: 'FRESH_RESOURCE' | 'NO_HISTORICAL_OUTSTANDING' | 'DRAINED';
    readonly drainReceiptDigest?: string;
  };
}
export interface RuntimeReadiness {
  readonly redisTransport?: RuntimeRedisTransport;
  readonly version: 1;
  readonly profile: RuntimeProfile;
  readonly role: RuntimeRole;
  readonly state: RuntimeState;
  readonly releaseId: string;
  readonly launchId: string;
  readonly manifestDigest: string | null;
  readonly resources: RuntimeResources;
  readonly protocols: typeof RUNTIME_PROTOCOLS;
  readonly cutoverEpoch: string;
  readonly permissions: readonly RuntimePermission[];
  readonly admission: { readonly run: boolean; readonly submit: boolean };
  readonly validUntil?: string | null;
}
