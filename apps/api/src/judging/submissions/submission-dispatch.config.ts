import { ConfigService } from '@nestjs/config';

export const SUBMISSION_DISPATCH_CONFIG = Symbol('SUBMISSION_DISPATCH_CONFIG');
export interface SubmissionDispatchConfig {
  batchSize: number;
  concurrency: number;
  leaseMs: number;
  retryMs: number;
  maxRetryMs: number;
  maxAttempts: number;
}

export function createSubmissionDispatchConfig(
  config: ConfigService,
): SubmissionDispatchConfig {
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const value = Number(config.get(key, fallback));
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      throw new Error(`Invalid dispatcher configuration: ${key}`);
    }
    return value;
  };
  const result = {
    batchSize: integer('SUBMISSION_DISPATCH_BATCH_SIZE', 10, 1, 100),
    concurrency: integer('SUBMISSION_DISPATCH_CONCURRENCY', 2, 1, 8),
    leaseMs: integer('SUBMISSION_DISPATCH_LEASE_MS', 60000, 45000, 600000),
    retryMs: integer('SUBMISSION_DISPATCH_RETRY_MS', 1000, 100, 30000),
    maxRetryMs: integer('SUBMISSION_DISPATCH_MAX_RETRY_MS', 30000, 100, 300000),
    maxAttempts: integer('SUBMISSION_DISPATCH_MAX_ATTEMPTS', 10, 1, 100),
  };
  if (result.retryMs > result.maxRetryMs)
    throw new Error('Dispatcher retry range is invalid.');
  return Object.freeze(result);
}
