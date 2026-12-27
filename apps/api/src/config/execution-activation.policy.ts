import type { EnvironmentVariables } from './env.validation.js';
import { assertExistingBootstrapAllowed } from './runtime-profile.validation.js';

export const EXECUTION_STARTUP_AUTHORIZATION = Symbol(
  'EXECUTION_STARTUP_AUTHORIZATION',
);

export type ExecutionActivationMode =
  | 'LEGACY'
  | 'PROTECTED_TEST'
  | 'INTEGRATION_PENDING_VERIFICATION'
  | 'PROTECTED_INTEGRATION_VERIFIED';

export interface ExecutionIntegrationManifest {
  version: 1;
  profile: 'stage4_1';
  activationMode: 'PROTECTED_INTEGRATION_VERIFIED';
  database: {
    host: '127.0.0.1';
    clientPort: 15432;
    serverPort: 5432;
    name: 'codecadence_stage4_1';
    username: string;
    markerSha256: string;
    migrations: string[];
  };
  redis: {
    host: '127.0.0.1';
    clientPort: 16380;
    username: string;
    markerSha256: string;
  };
  queueName: 'code-executions';
  providerUrl: 'http://127.0.0.1:2358';
  rateLimit: {
    cooldownSeconds: number;
    hourlyQuota: number;
    dailyQuota: number;
    concurrentExecutions: number;
  };
  execution: {
    queueConcurrency: number;
    maxAttempts: number;
    backoffMs: number;
    defaultCpuTimeSeconds: number;
    defaultWallTimeSeconds: number;
    defaultMemoryKb: number;
    reconciliationIntervalMs: number;
    reconciliationBatchSize: number;
    reconciliationConcurrency: number;
    reconciliationStaleMs: number;
  };
}

export interface ExecutionStartupAuthorization {
  readonly mode: ExecutionActivationMode;
  readonly manifest?: Readonly<ExecutionIntegrationManifest>;
}

export function createActivationPolicy(
  config: Pick<
    EnvironmentVariables,
    | 'NODE_ENV'
    | 'EXECUTION_PROTECTED_ENQUEUE_ENABLED'
    | 'EXECUTION_PROTECTED_INTEGRATION_ENABLED'
  > &
    Partial<Pick<EnvironmentVariables, 'RUNTIME_PROFILE'>>,
): ExecutionStartupAuthorization {
  assertExistingBootstrapAllowed(config);
  if (!config.EXECUTION_PROTECTED_ENQUEUE_ENABLED) {
    return { mode: 'LEGACY' };
  }
  if (config.NODE_ENV === 'test') return { mode: 'PROTECTED_TEST' };
  return { mode: 'INTEGRATION_PENDING_VERIFICATION' };
}

export class ExecutionActivationPolicy {
  constructor(private readonly authorization: ExecutionStartupAuthorization) {}

  get mode(): ExecutionActivationMode {
    return this.authorization.mode;
  }

  get isProtected(): boolean {
    if (this.mode === 'INTEGRATION_PENDING_VERIFICATION') {
      throw new Error('Protected integration is pending verification.');
    }
    return (
      this.mode === 'PROTECTED_TEST' ||
      this.mode === 'PROTECTED_INTEGRATION_VERIFIED'
    );
  }

  get isIntegration(): boolean {
    return this.mode === 'PROTECTED_INTEGRATION_VERIFIED';
  }

  assertRuntimeAuthorized(): void {
    if (this.mode === 'INTEGRATION_PENDING_VERIFICATION') {
      throw new Error('Protected integration was not verified before startup.');
    }
  }
}
