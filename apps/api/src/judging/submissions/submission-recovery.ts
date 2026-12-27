export const SubmissionDispatchRecovery = Object.freeze({
  FINALIZATION_REQUIRED: 'RECOVERY_FINALIZATION_REQUIRED',
  SUBMISSION_STATE: 'RECOVERY_SUBMISSION_STATE',
  TERMINAL_JOB: 'RECOVERY_TERMINAL_JOB',
  JOB_CONFLICT: 'RECOVERY_JOB_CONFLICT',
  RETRY_EXHAUSTED: 'RECOVERY_RETRY_EXHAUSTED',
  REDISPATCH_IN_PROGRESS: 'RECOVERY_REDISPATCH_IN_PROGRESS',
  WORKER_ELIGIBLE: 'RECOVERY_WORKER_ELIGIBLE',
  DEADLINE: 'RECOVERY_DEADLINE_EXPIRED',
  PROVIDER_UNCERTAIN: 'RECOVERY_PROVIDER_UNCERTAIN',
  INVARIANT: 'RECOVERY_INVARIANT',
  SESSION_LIMIT: 'RECOVERY_SESSION_LIMIT',
  REDIS_UNCERTAIN: 'RECOVERY_REDIS_UNCERTAIN',
} as const);
/** Classification grants no transmission authority. Only fresh PREPARED intent can. */
export function classifySubmissionAttempt(
  a: {
    state: string;
    provider_submission_reference?: string | null;
    intent_authorized_at?: Date | null;
    failure_code?: string | null;
    result_fingerprint?: string | null;
  },
  testVerdict: string | undefined,
):
  | 'PREPARED'
  | 'NOT_SENT'
  | 'RETIRED_NOT_SENT'
  | 'WAIT_REFERENCE'
  | 'POLL_REFERENCE'
  | 'RESOLVED'
  | 'SYSTEM_DISPOSITION'
  | 'INTEGRITY_CONFLICT' {
  if (
    a.state === 'PERMANENT_FAILURE' &&
    a.failure_code === 'NOT_SENT_RETRY_RETIRED'
  )
    return a.provider_submission_reference || a.result_fingerprint
      ? 'INTEGRITY_CONFLICT'
      : 'RETIRED_NOT_SENT';
  if (a.state === 'TERMINAL_CONFIRMED')
    return testVerdict &&
      testVerdict !== 'NOT_RUN' &&
      a.provider_submission_reference
      ? 'RESOLVED'
      : 'INTEGRITY_CONFLICT';
  if (a.state === 'PERMANENT_FAILURE')
    return testVerdict &&
      ['INTERNAL_ERROR', 'INFRASTRUCTURE_ERROR'].includes(testVerdict) &&
      a.result_fingerprint
      ? 'SYSTEM_DISPOSITION'
      : 'INTEGRITY_CONFLICT';
  if (testVerdict !== 'NOT_RUN') return 'INTEGRITY_CONFLICT';
  if (a.state === 'PREPARED')
    return a.intent_authorized_at || a.provider_submission_reference
      ? 'INTEGRITY_CONFLICT'
      : 'PREPARED';
  if (a.state === 'NOT_SENT')
    return a.provider_submission_reference ||
      a.failure_code !== 'TRANSPORT_CONFIRMED_NOT_SENT'
      ? 'INTEGRITY_CONFLICT'
      : 'NOT_SENT';
  if (!a.intent_authorized_at) return 'INTEGRITY_CONFLICT';
  if (a.state === 'REFERENCE_PERSISTED')
    return a.provider_submission_reference
      ? 'POLL_REFERENCE'
      : 'INTEGRITY_CONFLICT';
  if (a.state === 'POTENTIALLY_ACCEPTED')
    return a.provider_submission_reference
      ? 'INTEGRITY_CONFLICT'
      : 'WAIT_REFERENCE';
  if (a.state === 'AMBIGUOUS') return 'WAIT_REFERENCE';
  return 'INTEGRITY_CONFLICT';
}
export const knownSubmissionRecoveryCodes: readonly string[] = Object.values(
  SubmissionDispatchRecovery,
);
export function workerRecoveryAuthorized(
  code: string | null,
  message: string | null,
  version: string,
): boolean {
  if (
    code !== SubmissionDispatchRecovery.WORKER_ELIGIBLE ||
    !message ||
    message.length > 2048
  )
    return false;
  try {
    return JSON.parse(message).workerVersion === version;
  } catch {
    return false;
  }
}
