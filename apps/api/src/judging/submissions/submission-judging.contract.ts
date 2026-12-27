import type { SubmissionWorkerClaim } from './submission-worker.persistence.js';
import type { SubmissionExecutionSnapshot } from './submission-execution-provider.js';
export const FINALIZATION_REQUIRED_CODE = 'RECOVERY_FINALIZATION_REQUIRED';
export const NOT_SENT_RETIRED = 'NOT_SENT_RETRY_RETIRED';
export const AMBIGUITY_WINDOW_MS = 30000;
export const MAX_TEST_ATTEMPTS = 3;
export interface AttemptIdentity {
  submissionId: string;
  ordinal: number;
  attemptId: string;
  providerAttemptId: string;
}
export interface SenderIdentity extends AttemptIdentity {
  senderToken: string;
  senderVersion: string;
}
export interface NonTransmissionEvidence {
  readonly kind: 'CONFIRMED_NOT_TRANSMITTED';
}
export interface JudgingAttempt {
  id: string;
  submission_id: string;
  ordinal: number;
  attempt_number: number;
  provider_attempt_id: string;
  state: string;
  provider_submission_reference: string | null;
  worker_claim_token: string;
  worker_claim_version: string;
  started_at: Date;
  intent_authorized_at: Date | null;
  submitted_at: Date | null;
  completed_at: Date | null;
  result_fingerprint: string | null;
  failure_code: string | null;
}
export interface FinalizationRequirement {
  version: 1;
  submissionId: string;
  generation: string;
  reason: 'ALL_ACCEPTED' | 'USER_FAILURE' | 'SYSTEM_FAILURE';
  ordinal: number | null;
  code: string;
}
export interface CurrentExecution {
  claim: SubmissionWorkerClaim;
  schemaVersion: 1;
  databaseNow: Date;
  leaseExpiresAt: Date;
  processingDeadlineAt: Date;
  ordinal: number;
  totalCount: number;
  expectedOutput: string;
  comparison: 'EXACT' | 'TRIM_WHITESPACE';
  execution: SubmissionExecutionSnapshot;
  attempt: JudgingAttempt | null;
}
export type JudgingFailureKind =
  | 'OWNERSHIP_LOST'
  | 'POLICY_INELIGIBLE'
  | 'DEADLINE_EXHAUSTED'
  | 'STATE_CONFLICT'
  | 'INTEGRITY_CONFLICT'
  | 'DATABASE_UNAVAILABLE'
  | 'COMMIT_UNCONFIRMED'
  | 'ATTEMPTS_EXHAUSTED';
export type JudgingResult<T = undefined> =
  | { kind: 'CONFIRMED'; value: T }
  | { kind: 'EXISTING'; value: T }
  | { kind: 'FINALIZATION_REQUIRED'; requirement: FinalizationRequirement }
  | { kind: JudgingFailureKind; code: string };
export interface DeadlineResolutionAuthority {
  submissionId: string;
  workerVersion: string;
  outboxToken: string;
  outboxVersion: string;
}
export function safeJudgingCode(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(code);
}
export function parseFinalization(
  value: unknown,
): FinalizationRequirement | null {
  try {
    const x = typeof value === 'string' ? JSON.parse(value) : value;
    if (typeof value === 'string' && value.length > 2048) return null;
    if (
      !x ||
      x.version !== 1 ||
      typeof x.submissionId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        x.submissionId,
      ) ||
      typeof x.generation !== 'string' ||
      !/^[1-9][0-9]{0,18}$/.test(x.generation) ||
      BigInt(x.generation) > 9223372036854775807n ||
      !['ALL_ACCEPTED', 'USER_FAILURE', 'SYSTEM_FAILURE'].includes(x.reason) ||
      !(
        x.ordinal === null ||
        (Number.isSafeInteger(x.ordinal) && x.ordinal >= 0)
      ) ||
      !safeJudgingCode(x.code)
    )
      return null;
    return {
      version: 1,
      submissionId: x.submissionId,
      generation: x.generation,
      reason: x.reason,
      ordinal: x.ordinal,
      code: x.code,
    };
  } catch {
    return null;
  }
}
