import { DataSource, type EntityManager } from 'typeorm';

export function submissionDatabaseCode(error: unknown): string | undefined {
  return (
    (error as { driverError?: { code?: string }; code?: string } | null)
      ?.driverError?.code ?? (error as { code?: string } | null)?.code
  );
}
export function isRetryableSubmissionTransaction(error: unknown): boolean {
  return ['40001', '40P01'].includes(submissionDatabaseCode(error) ?? '');
}
export function isUncertainSubmissionTransaction(error: unknown): boolean {
  const code = submissionDatabaseCode(error);
  return (
    code?.startsWith('08') === true ||
    ['ECONNRESET', 'EPIPE', 'ETIMEDOUT', '57P01'].includes(code ?? '') ||
    (error instanceof Error &&
      /connection.*(closed|terminated)|socket hang up/i.test(error.message))
  );
}

// Retries only errors proving transaction abortion. Connection/commit uncertainty is never retried here.
export async function submissionTransaction<T>(
  database: DataSource,
  operation: (manager: EntityManager) => Promise<T>,
  options = {
    transactionAttempts: 3,
    lockTimeoutMs: 1000,
    statementTimeoutMs: 3000,
  },
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await database.transaction(async (manager) => {
        await manager.query(
          "SELECT set_config('lock_timeout',$1,true), set_config('statement_timeout',$2,true)",
          [`${options.lockTimeoutMs}ms`, `${options.statementTimeoutMs}ms`],
        );
        return operation(manager);
      });
    } catch (error) {
      if (
        !isRetryableSubmissionTransaction(error) ||
        attempt >= options.transactionAttempts
      )
        throw error;
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          10 * 2 ** (attempt - 1) + Math.floor(Math.random() * 11),
        ),
      );
    }
  }
}
