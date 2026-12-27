import type { EntityManager } from 'typeorm';
import type { Submission } from '../entities/submission.entity.js';
import type { SubmissionTestResult } from '../entities/submission-test-result.entity.js';
import type { SubmissionDispatchOutbox } from './entities/submission-dispatch-outbox.entity.js';
import {
  FINALIZATION_REQUIRED_CODE,
  NOT_SENT_RETIRED,
  parseFinalization,
  type JudgingAttempt,
  type FinalizationRequirement,
  type CurrentExecution,
} from './submission-judging.contract.js';
import {
  isSubmissionPolicyEligible,
  validateExpectedOutput,
  validOutputText,
  JUDGE0_CAPTURE_PROFILE,
} from './submission-output-policy.js';
import type { SubmissionWorkerClaim } from './submission-worker.persistence.js';
export interface LockedJudgingState {
  submission: Submission | null;
  outbox: SubmissionDispatchOutbox | null;
  tests: SubmissionTestResult[];
  attempts: JudgingAttempt[];
  now: Date;
}
export class JudgingAbort extends Error {
  constructor(
    readonly kind:
      | 'OWNERSHIP_LOST'
      | 'POLICY_INELIGIBLE'
      | 'DEADLINE_EXHAUSTED'
      | 'STATE_CONFLICT'
      | 'INTEGRITY_CONFLICT',
    readonly code: string,
  ) {
    super(code);
  }
}
export async function lockJudgingState(
  manager: EntityManager,
  id: string,
): Promise<LockedJudgingState> {
  const submission =
    (
      await manager.query<Submission[]>(
        'SELECT * FROM submissions WHERE id=$1 FOR UPDATE',
        [id],
      )
    )[0] ?? null;
  if (!submission)
    return {
      submission: null,
      outbox: null,
      tests: [],
      attempts: [],
      now: new Date(0),
    };
  const outbox =
    (
      await manager.query<SubmissionDispatchOutbox[]>(
        'SELECT * FROM submission_dispatch_outbox WHERE submission_id=$1 FOR UPDATE',
        [id],
      )
    )[0] ?? null;
  const tests = await manager.query<SubmissionTestResult[]>(
    'SELECT * FROM submission_test_results WHERE submission_id=$1 ORDER BY ordinal FOR UPDATE',
    [id],
  );
  const attempts = await manager.query<JudgingAttempt[]>(
    'SELECT * FROM submission_judge_attempts WHERE submission_id=$1 ORDER BY ordinal,attempt_number FOR UPDATE',
    [id],
  );
  const now = (
    await manager.query<{ now: Date }[]>('SELECT clock_timestamp() AS now')
  )[0].now;
  return { submission, outbox, tests, attempts, now };
}
export function checkpoint(
  state: LockedJudgingState,
): FinalizationRequirement | null {
  if (state.outbox?.last_error_code !== FINALIZATION_REQUIRED_CODE) return null;
  const value = parseFinalization(state.outbox.last_error_message);
  if (
    !value ||
    value.submissionId !== state.submission?.id ||
    value.generation !== state.submission.worker_claim_version ||
    (value.ordinal !== null &&
      value.ordinal >= state.submission.total_test_count!) ||
    (value.reason === 'ALL_ACCEPTED' && value.ordinal !== null) ||
    (value.reason === 'USER_FAILURE' && value.ordinal === null)
  )
    throw new JudgingAbort('INTEGRITY_CONFLICT', 'CHECKPOINT_INVALID');
  return value;
}
export function requireJudgingAuthority(
  state: LockedJudgingState,
  claim: SubmissionWorkerClaim,
): void {
  const s = state.submission;
  if (
    !s ||
    s.id !== claim.submissionId ||
    s.status !== 'RUNNING' ||
    s.worker_claim_token !== claim.token ||
    s.worker_claim_version !== claim.version ||
    !s.lease_expires_at ||
    s.lease_expires_at <= state.now
  )
    throw new JudgingAbort('OWNERSHIP_LOST', 'WORKER_AUTHORITY_LOST');
  if (
    !isSubmissionPolicyEligible(
      s.judging_schema_version,
      s.output_policy_snapshot,
    )
  )
    throw new JudgingAbort('POLICY_INELIGIBLE', 'OUTPUT_POLICY_INELIGIBLE');
  if (!s.processing_deadline_at || s.processing_deadline_at <= state.now)
    throw new JudgingAbort(
      'DEADLINE_EXHAUSTED',
      'PROCESSING_DEADLINE_EXHAUSTED',
    );
}
export function validateManifest(state: LockedJudgingState): void {
  const s = state.submission;
  if (
    !s ||
    !Number.isSafeInteger(s.total_test_count) ||
    s.total_test_count! <= 0 ||
    state.tests.length !== s.total_test_count ||
    state.tests.some(
      (t, i) => t.ordinal !== i || t.problem_id !== s.problem_id,
    ) ||
    s.passed_test_count !==
      state.tests.filter((t) => t.verdict === 'ACCEPTED').length
  )
    throw new JudgingAbort('INTEGRITY_CONFLICT', 'TEST_MANIFEST_INCONSISTENT');
  let unresolved = false,
    failed = false;
  for (const t of state.tests) {
    if (
      (t.verdict === 'NOT_RUN' &&
        (t.actual_output !== null ||
          t.runtime_ms !== null ||
          t.memory_kb !== null)) ||
      (t.verdict === 'ACCEPTED' && !validOutputText(t.actual_output)) ||
      ![t.runtime_ms, t.memory_kb].every(
        (v) => v === null || (Number.isSafeInteger(v) && v >= 0),
      )
    )
      throw new JudgingAbort(
        'INTEGRITY_CONFLICT',
        'TEST_EVIDENCE_INCONSISTENT',
      );
    if (t.verdict === 'NOT_RUN') {
      unresolved = true;
      continue;
    }
    const resolutions = state.attempts.filter(
      (a) =>
        a.ordinal === t.ordinal &&
        (a.state === 'TERMINAL_CONFIRMED' ||
          (a.state === 'PERMANENT_FAILURE' &&
            a.failure_code !== NOT_SENT_RETIRED &&
            a.result_fingerprint !== null)),
    );
    if (resolutions.length !== 1)
      throw new JudgingAbort(
        'INTEGRITY_CONFLICT',
        'RESOLVED_TEST_ATTEMPT_INCONSISTENT',
      );
    if (unresolved || failed)
      throw new JudgingAbort('INTEGRITY_CONFLICT', 'TEST_PREFIX_INCONSISTENT');
    if (t.verdict !== 'ACCEPTED') failed = true;
  }
  for (const a of state.attempts) {
    const t = state.tests[a.ordinal];
    if (
      !['TERMINAL_CONFIRMED', 'PERMANENT_FAILURE'].includes(a.state) &&
      t?.verdict !== 'NOT_RUN'
    )
      throw new JudgingAbort(
        'INTEGRITY_CONFLICT',
        'ACTIVE_ATTEMPT_ON_RESOLVED_TEST',
      );
    if (
      !t ||
      a.submission_id !== s.id ||
      a.attempt_number < 1 ||
      a.attempt_number > 3 ||
      (a.state === 'TERMINAL_CONFIRMED' && t.verdict === 'NOT_RUN') ||
      (a.state === 'PERMANENT_FAILURE' &&
        a.result_fingerprint &&
        t.verdict === 'NOT_RUN')
    )
      throw new JudgingAbort(
        'INTEGRITY_CONFLICT',
        'ATTEMPT_RESULT_INCONSISTENT',
      );
  }
}
export function deriveFinalization(
  state: LockedJudgingState,
): Omit<
  FinalizationRequirement,
  'version' | 'submissionId' | 'generation'
> | null {
  validateManifest(state);
  const failure = state.tests.find(
    (t) => !['NOT_RUN', 'ACCEPTED'].includes(t.verdict),
  );
  if (failure)
    return {
      reason: ['INTERNAL_ERROR', 'INFRASTRUCTURE_ERROR'].includes(
        failure.verdict,
      )
        ? 'SYSTEM_FAILURE'
        : 'USER_FAILURE',
      ordinal: failure.ordinal,
      code: 'TEST_' + failure.verdict,
    };
  if (
    state.tests.length > 0 &&
    state.tests.every((t) => t.verdict === 'ACCEPTED')
  )
    return {
      reason: 'ALL_ACCEPTED',
      ordinal: null,
      code: 'ALL_TESTS_ACCEPTED',
    };
  return null;
}
export function currentExecution(
  state: LockedJudgingState,
  claim: SubmissionWorkerClaim,
): CurrentExecution {
  const s = state.submission!;
  if (
    !Number.isSafeInteger(s.total_test_count) ||
    s.total_test_count! <= 0 ||
    state.tests.length !== s.total_test_count ||
    state.tests.some(
      (t, i) => t.ordinal !== i || t.problem_id !== s.problem_id,
    ) ||
    s.passed_test_count !==
      state.tests.filter((t) => t.verdict === 'ACCEPTED').length
  )
    throw new JudgingAbort('INTEGRITY_CONFLICT', 'TEST_MANIFEST_INCONSISTENT');
  const current = state.tests.find((t) => t.verdict === 'NOT_RUN');
  if (
    !current ||
    deriveFinalization(state) ||
    s.current_test_ordinal !== current.ordinal ||
    state.tests.slice(current.ordinal).some((t) => t.verdict !== 'NOT_RUN')
  )
    throw new JudgingAbort('STATE_CONFLICT', 'CURRENT_ORDINAL_INCONSISTENT');
  const positive = (v: unknown, max: number) =>
    Number.isSafeInteger(v) && (v as number) > 0 && (v as number) <= max;
  if (
    s.judge_mode_snapshot !== 'STDIO' ||
    !['EXACT', 'TRIM_WHITESPACE'].includes(
      s.output_comparison_snapshot ?? '',
    ) ||
    !validOutputText(s.source_code) ||
    !s.source_code ||
    Buffer.byteLength(s.source_code) > JUDGE0_CAPTURE_PROFILE.maxSourceBytes ||
    !validOutputText(current.input_snapshot) ||
    Buffer.byteLength(current.input_snapshot) >
      JUDGE0_CAPTURE_PROFILE.maxInputBytes ||
    !validateExpectedOutput(
      s.output_policy_snapshot,
      current.expected_output_snapshot,
    ) ||
    !positive(s.provider_language_id_snapshot, 2147483647) ||
    !positive(s.cpu_time_limit_ms_snapshot, 5000) ||
    !positive(s.wall_time_limit_ms_snapshot, 10000) ||
    s.wall_time_limit_ms_snapshot! < s.cpu_time_limit_ms_snapshot! ||
    !positive(s.memory_limit_mb_snapshot, 256) ||
    s.cpu_time_limit_ms_snapshot! < 100 ||
    s.wall_time_limit_ms_snapshot! < 1000 ||
    s.memory_limit_mb_snapshot! < 64
  )
    throw new JudgingAbort('INTEGRITY_CONFLICT', 'EXECUTION_SNAPSHOT_INVALID');
  const active = state.attempts.filter(
    (a) => !['TERMINAL_CONFIRMED', 'PERMANENT_FAILURE'].includes(a.state),
  );
  if (
    active.length > 1 ||
    active.some((a) => a.ordinal !== current.ordinal) ||
    state.attempts.some(
      (a) =>
        a.state === 'TERMINAL_CONFIRMED' &&
        state.tests[a.ordinal]?.verdict === 'NOT_RUN',
    )
  )
    throw new JudgingAbort('INTEGRITY_CONFLICT', 'ATTEMPT_RESULT_INCONSISTENT');
  const attempt = active[0] ?? null;
  if (
    attempt?.state === 'PREPARED' &&
    (attempt.intent_authorized_at ||
      attempt.worker_claim_token !== claim.token ||
      attempt.worker_claim_version !== claim.version)
  )
    throw new JudgingAbort(
      'INTEGRITY_CONFLICT',
      'PREPARATION_OWNER_INCONSISTENT',
    );
  if (
    attempt &&
    ['POTENTIALLY_ACCEPTED', 'AMBIGUOUS', 'REFERENCE_PERSISTED'].includes(
      attempt.state,
    ) &&
    !attempt.intent_authorized_at
  )
    throw new JudgingAbort('INTEGRITY_CONFLICT', 'HISTORICAL_INTENT_UNKNOWN');
  if (
    state.attempts.some(
      (a) =>
        a.state === 'PERMANENT_FAILURE' &&
        a.ordinal === current.ordinal &&
        a.failure_code !== NOT_SENT_RETIRED,
    )
  )
    throw new JudgingAbort(
      'STATE_CONFLICT',
      'PERMANENT_DISPOSITION_REQUIRES_RESOLUTION',
    );
  return {
    claim: { ...claim },
    schemaVersion: 1,
    databaseNow: state.now,
    leaseExpiresAt: s.lease_expires_at!,
    processingDeadlineAt: s.processing_deadline_at!,
    ordinal: current.ordinal,
    totalCount: s.total_test_count!,
    expectedOutput: current.expected_output_snapshot,
    comparison: s.output_comparison_snapshot as 'EXACT' | 'TRIM_WHITESPACE',
    execution: {
      output_policy_snapshot: s.output_policy_snapshot,
      source_code: s.source_code,
      input_snapshot: current.input_snapshot,
      provider_language_id_snapshot: s.provider_language_id_snapshot!,
      cpu_time_limit_ms_snapshot: s.cpu_time_limit_ms_snapshot!,
      wall_time_limit_ms_snapshot: s.wall_time_limit_ms_snapshot!,
      memory_limit_mb_snapshot: s.memory_limit_mb_snapshot!,
      judge_mode_snapshot: 'STDIO',
    },
    attempt,
  };
}
