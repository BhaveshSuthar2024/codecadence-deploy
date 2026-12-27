import type { SubmissionWorkerConfig } from './submission-worker.config.js';
export const SUBMISSION_WORKER_RUNTIME_CONFIG = Symbol(
  'SUBMISSION_WORKER_RUNTIME_CONFIG',
);
export interface SubmissionWorkerRuntimeConfig {
  enabled: boolean;
  concurrency: number;
  shutdownTimeoutMs: number;
  databaseAcquireTimeoutMs: number;
}
export function createSubmissionWorkerRuntimeConfig(
  source: { get(key: string, fallback: any): unknown },
  worker: SubmissionWorkerConfig,
): SubmissionWorkerRuntimeConfig {
  const flag = source.get('SUBMISSION_WORKER_ENABLED', false);
  if (![true, false, 'true', 'false'].includes(flag as boolean))
    throw new Error('SUBMISSION_WORKER_ENABLED must be boolean.');
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const n = Number(source.get(key, fallback));
    if (!Number.isSafeInteger(n) || n < min || n > max)
      throw new Error(`Invalid submission runtime setting: ${key}`);
    return n;
  };
  const result = {
    enabled: flag === true || flag === 'true',
    concurrency: integer('SUBMISSION_WORKER_CONCURRENCY', 1, 1, 4),
    shutdownTimeoutMs: integer(
      'SUBMISSION_WORKER_SHUTDOWN_TIMEOUT_MS',
      30000,
      1000,
      60000,
    ),
    databaseAcquireTimeoutMs: integer(
      'SUBMISSION_WORKER_DATABASE_ACQUIRE_TIMEOUT_MS',
      2000,
      100,
      5000,
    ),
  };
  const budget = result.databaseAcquireTimeoutMs + worker.statementTimeoutMs;
  if (budget >= worker.leaseMs / 3 || result.shutdownTimeoutMs < budget)
    throw new Error('Invalid submission runtime timing budget.');
  return Object.freeze(result);
}
