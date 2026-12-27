import type { ConfigService } from '@nestjs/config';
import type { ExecutionProvider } from '../judging/execution/execution-provider.js';
import type { SubmissionExecutionProvider } from '../judging/submissions/submission-execution-provider.js';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from './protected-runtime.service.js';
import { runtimeEnvironment } from './runtime-configuration.js';

const providers = new WeakMap<
  object,
  { runtime: ProtectedRuntimeService; kind: 'RUN' | 'SUBMIT' }
>();
function bindConfiguration(
  runtime: ProtectedRuntimeService,
  config: ConfigService,
): void {
  const expected = runtimeEnvironment(runtime.snapshot);
  for (const key of [
    'JUDGE0_URL',
    'JUDGE0_AUTH_TOKEN',
    'JUDGE0_REQUEST_TIMEOUT_MS',
    'JUDGE0_POLL_INTERVAL_MS',
    'JUDGE0_POLL_TIMEOUT_MS',
  ])
    if (config.get(key) !== expected[key])
      throw new Error('Actual DI provider configuration mismatch.');
}
export function assertRuntimeProvider(
  runtime: ProtectedRuntimeService,
  provider: object,
  kind: 'RUN' | 'SUBMIT',
): void {
  const proof = providers.get(provider);
  if (proof?.runtime !== runtime || proof.kind !== kind)
    throw new Error('Actual DI provider identity mismatch.');
}
export function protectExecutionProvider(
  provider: ExecutionProvider,
  config: ConfigService,
  runtime?: ProtectedRuntimeService,
): ExecutionProvider {
  if (!runtime) return provider;
  bindConfiguration(runtime, config);
  const wrapped: ExecutionProvider = Object.freeze({
    verifyConfiguration: () => provider.verifyConfiguration(),
    execute: async () => {
      throw new Error(
        'Legacy provider execution is forbidden in application runtimes.',
      );
    },
    prepareSubmission: async (
      ...args: Parameters<ExecutionProvider['prepareSubmission']>
    ) => {
      assertRuntimePermission(runtime, 'RUN_PROCESS');
      const send = await provider.prepareSubmission(...args);
      return () => {
        assertRuntimePermission(runtime, 'RUN_PROCESS');
        return send();
      };
    },
    pollSubmission: (
      ...args: Parameters<ExecutionProvider['pollSubmission']>
    ) => {
      assertRuntimePermission(runtime, 'RUN_PROCESS');
      return provider.pollSubmission(...args);
    },
  });
  providers.set(wrapped, { runtime, kind: 'RUN' });
  return wrapped;
}
export function protectSubmissionProvider(
  provider: SubmissionExecutionProvider,
  config: ConfigService,
  runtime?: ProtectedRuntimeService,
): SubmissionExecutionProvider {
  if (!runtime) return provider;
  bindConfiguration(runtime, config);
  const wrapped: SubmissionExecutionProvider = Object.freeze({
    prepare: (...args: Parameters<SubmissionExecutionProvider['prepare']>) => {
      assertRuntimePermission(runtime, 'SUBMIT_PROCESS');
      const prepared = provider.prepare(...args);
      if (prepared.kind !== 'PREPARED') return prepared;
      return {
        kind: 'PREPARED' as const,
        transmit: (...sendArgs: Parameters<typeof prepared.transmit>) => {
          assertRuntimePermission(runtime, 'SUBMIT_PROCESS');
          return prepared.transmit(...sendArgs);
        },
      };
    },
    observe: (...args: Parameters<SubmissionExecutionProvider['observe']>) => {
      assertRuntimePermission(runtime, 'SUBMIT_PROCESS');
      return provider.observe(...args);
    },
  });
  providers.set(wrapped, { runtime, kind: 'SUBMIT' });
  return wrapped;
}
