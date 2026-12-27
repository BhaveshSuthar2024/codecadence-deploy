import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { parseEnv } from 'node:util';
import { ConfigModule } from '@nestjs/config';
import { Global, Module, type DynamicModule } from '@nestjs/common';
import {
  createRuntimeConfiguration,
  freezeRuntimeValue,
  runtimeEnvironment,
  type RuntimeConfiguration,
} from './runtime-configuration.js';
import { validate, type EnvironmentVariables } from './env.validation.js';
import type { RuntimeRole } from './runtime-contracts.js';

export interface BootstrapConfiguration {
  readonly environment: Readonly<EnvironmentVariables>;
  readonly raw: Readonly<Record<string, unknown>>;
  readonly snapshot?: RuntimeConfiguration;
  readonly stage41: boolean;
}
export function assertBootstrapSnapshot(
  configuration: BootstrapConfiguration,
  role: RuntimeRole,
): void {
  if (
    !configuration.snapshot ||
    configuration.stage41 ||
    configuration.snapshot.role !== role ||
    configuration.environment !== runtimeEnvironment(configuration.snapshot)
  )
    throw new Error('Runtime role or immutable snapshot identity mismatch.');
}
/** Explicit local file only. Production never reads dotenv; process.env is never mutated. */
export async function loadBootstrapConfiguration(
  role: RuntimeRole,
  input: Record<string, unknown> = process.env,
): Promise<BootstrapConfiguration> {
  const environment = { ...input };
  let file: Record<string, string> | undefined;
  if (environment.APPLICATION_ENV_FILE) {
    if (
      environment.NODE_ENV === 'production' ||
      typeof environment.APPLICATION_ENV_FILE !== 'string' ||
      !isAbsolute(environment.APPLICATION_ENV_FILE)
    )
      throw new Error(
        'Application environment file is invalid for this runtime.',
      );
    file = Object.fromEntries(
      Object.entries(
        parseEnv(await readFile(environment.APPLICATION_ENV_FILE, 'utf8')),
      ).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
    if (file.NODE_ENV === 'production')
      throw new Error('Production cannot load application environment files.');
    for (const [key, value] of Object.entries(file))
      if (environment[key] !== undefined && String(environment[key]) !== value)
        throw new Error(`Conflicting environment sources for ${key}.`);
  }
  const raw = { ...file, ...environment };
  if (raw.EXECUTION_PROTECTED_INTEGRATION_ENABLED === 'true') {
    const validated = validate(raw);
    return freezeRuntimeValue({ environment: validated, raw, stage41: true });
  }
  const snapshot = createRuntimeConfiguration(raw, role);
  return Object.freeze({
    environment: runtimeEnvironment(snapshot),
    raw: freezeRuntimeValue(raw),
    snapshot,
    stage41: false,
  });
}
export const BOOTSTRAP_ENVIRONMENT = Symbol('BOOTSTRAP_ENVIRONMENT');
@Global()
@Module({})
class ValidatedConfigurationModule {}
export function snapshotConfigModule(
  config: BootstrapConfiguration,
): DynamicModule {
  return {
    module: ValidatedConfigurationModule,
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        ignoreEnvVars: true,
        skipProcessEnv: true,
        load: [() => ({ ...config.environment })],
      }),
    ],
    providers: [
      { provide: BOOTSTRAP_ENVIRONMENT, useValue: config.environment },
    ],
    exports: [BOOTSTRAP_ENVIRONMENT],
  };
}
