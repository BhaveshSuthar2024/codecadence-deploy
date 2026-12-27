import type { EntityManager } from 'typeorm';
import {
  workerRecoveryAuthorized,
  classifySubmissionAttempt,
} from './submission-recovery.js';

export interface ResumeEvidence {
  workerToken: string;
  workerVersion: string;
  message: string;
}
export async function resumeDeliveryEvidence(
  manager: EntityManager,
  s: Record<string, any>,
  o: Record<string, any>,
  maxSessions: number,
): Promise<ResumeEvidence | null> {
  const now = (await manager.query('SELECT clock_timestamp() AS now'))[0]
    .now as Date;
  if (
    s.judging_schema_version !== 1 ||
    s.status !== 'RUNNING' ||
    !s.worker_claim_token ||
    !s.lease_expires_at ||
    s.lease_expires_at > now ||
    s.processing_deadline_at <= now ||
    s.judge_attempts >= maxSessions ||
    s.judge_job_id !== s.id ||
    !s.judge_started_at ||
    o.job_id !== s.id ||
    !workerRecoveryAuthorized(
      o.last_error_code,
      o.last_error_message,
      s.worker_claim_version,
    )
  )
    return null;
  let metadata: Record<string, unknown>;
  try {
    metadata = JSON.parse(o.last_error_message);
  } catch {
    return null;
  }
  const receipt =
    o.receipt_at ??
    o.dispatched_at?.toISOString() ??
    metadata.previousReceiptAt;
  if (
    typeof receipt !== 'string' ||
    !Number.isFinite(new Date(receipt).getTime())
  )
    return null;
  const tests = await manager.query(
    'SELECT ordinal,verdict FROM submission_test_results WHERE submission_id=$1 ORDER BY ordinal FOR UPDATE',
    [s.id],
  );
  const attempts = await manager.query(
    'SELECT * FROM submission_judge_attempts WHERE submission_id=$1 ORDER BY ordinal,attempt_number FOR UPDATE',
    [s.id],
  );
  if (
    tests.length !== s.total_test_count ||
    tests.some((t: any, i: number) => t.ordinal !== i) ||
    attempts.some(
      (a: any) =>
        classifySubmissionAttempt(a, tests[a.ordinal]?.verdict) ===
        'INTEGRITY_CONFLICT',
    )
  )
    return null;
  if (
    attempts.some((a: any) =>
      a.state === 'TERMINAL_CONFIRMED'
        ? tests[a.ordinal]?.verdict === 'NOT_RUN'
        : a.state === 'PREPARED' &&
          (tests[a.ordinal]?.verdict !== 'NOT_RUN' ||
            a.worker_claim_token !== s.worker_claim_token ||
            a.worker_claim_version !== s.worker_claim_version),
    )
  )
    return null;
  const message = JSON.stringify({
    ...metadata,
    workerVersion: s.worker_claim_version,
    resumeDelivery: true,
    previousReceiptAt: receipt,
  });
  if (message.length > 2048) return null;
  return {
    workerToken: s.worker_claim_token,
    workerVersion: s.worker_claim_version,
    message,
  };
}
