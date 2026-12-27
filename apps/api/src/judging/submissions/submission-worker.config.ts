export const SUBMISSION_WORKER_CONFIG = Symbol('SUBMISSION_WORKER_CONFIG');
export interface SubmissionWorkerConfig {
  leaseMs: number;
  heartbeatMs: number;
  maxSessions: number;
  transactionAttempts: number;
  lockTimeoutMs: number;
  statementTimeoutMs: number;
}

export function createSubmissionWorkerConfig(config: {
  get(key: string, fallback: number): unknown;
}): SubmissionWorkerConfig {
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const value = Number(config.get(key, fallback));
    if (!Number.isSafeInteger(value) || value < min || value > max)
      throw new Error(`Invalid submission worker configuration: ${key}`);
    return value;
  };
  const result = {
    leaseMs: integer('SUBMISSION_WORKER_LEASE_MS', 60000, 15000, 300000),
    heartbeatMs: integer('SUBMISSION_WORKER_HEARTBEAT_MS', 10000, 1000, 60000),
    maxSessions: integer('SUBMISSION_WORKER_MAX_SESSIONS', 8, 1, 100),
    transactionAttempts: integer(
      'SUBMISSION_WORKER_TRANSACTION_ATTEMPTS',
      3,
      1,
      5,
    ),
    lockTimeoutMs: integer(
      'SUBMISSION_WORKER_LOCK_TIMEOUT_MS',
      1000,
      100,
      5000,
    ),
    statementTimeoutMs: integer(
      'SUBMISSION_WORKER_STATEMENT_TIMEOUT_MS',
      3000,
      500,
      10000,
    ),
  };
  if (
    result.heartbeatMs * 3 > result.leaseMs ||
    result.lockTimeoutMs >= result.statementTimeoutMs ||
    result.statementTimeoutMs >= result.heartbeatMs
  )
    throw new Error('Invalid submission worker timing relationships.');
  return Object.freeze(result);
}
