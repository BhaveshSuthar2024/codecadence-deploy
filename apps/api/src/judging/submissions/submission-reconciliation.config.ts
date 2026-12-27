export const SUBMISSION_RECONCILIATION_CONFIG = Symbol(
  'SUBMISSION_RECONCILIATION_CONFIG',
);
export interface SubmissionReconciliationConfig {
  batchSize: number;
  concurrency: number;
  leaseMs: number;
  retryMs: number;
  maxRetryMs: number;
}
export function createSubmissionReconciliationConfig(config: {
  get(key: string, fallback: number): unknown;
}): SubmissionReconciliationConfig {
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const value = Number(config.get(key, fallback));
    if (!Number.isSafeInteger(value) || value < min || value > max)
      throw new Error(
        `Invalid submission reconciliation configuration: ${key}`,
      );
    return value;
  };
  const result = {
    batchSize: integer('SUBMISSION_RECOVERY_BATCH_SIZE', 20, 1, 100),
    concurrency: integer('SUBMISSION_RECOVERY_CONCURRENCY', 2, 1, 8),
    leaseMs: integer('SUBMISSION_RECOVERY_LEASE_MS', 60000, 30000, 300000),
    retryMs: integer('SUBMISSION_RECOVERY_RETRY_MS', 1000, 100, 30000),
    maxRetryMs: integer(
      'SUBMISSION_RECOVERY_MAX_RETRY_MS',
      30000,
      1000,
      300000,
    ),
  };
  if (result.retryMs > result.maxRetryMs)
    throw new Error('Invalid recovery retry range');
  return Object.freeze(result);
}
