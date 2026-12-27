import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { DataSource, type EntityManager } from 'typeorm';
import { SubmissionVerdict } from '../entities/submission.entity.js';
import {
  lockJudgingState,
  validateManifest,
  deriveFinalization,
  checkpoint,
  JudgingAbort,
  type LockedJudgingState,
} from './submission-judging.state.js';
import {
  FINALIZATION_REQUIRED_CODE,
  NOT_SENT_RETIRED,
  parseFinalization,
  safeJudgingCode,
  type FinalizationRequirement,
  type DeadlineResolutionAuthority,
  type JudgingResult,
} from './submission-judging.contract.js';
import {
  isSubmissionPolicyEligible,
  validOutputText,
  resolveOutputPolicy,
} from './submission-output-policy.js';
import { validProviderReference } from './submission-provider-decoder.js';
import {
  resultFingerprint,
  systemTestDecision,
  type PersistedTestDecision,
} from './submission-result-fingerprint.js';
import {
  submissionTransaction,
  isUncertainSubmissionTransaction,
} from './submission-transaction.js';
import {
  SUBMISSION_WORKER_CONFIG,
  type SubmissionWorkerConfig,
} from './submission-worker.config.js';
import type { SubmissionWorkerClaim } from './submission-worker.persistence.js';
import {
  lockExistingSubmissionQuota,
  requireOutstandingSubmissionQuota,
  releaseOutstandingSubmissionQuota,
  SubmissionQuotaIntegrityError,
} from './submission-quota.persistence.js';

type CheckpointOperation = {
  kind: 'CHECKPOINT';
  checkpoint: FinalizationRequirement;
};
type DeadlineOperation = {
  kind: 'DEADLINE';
  submissionId: string;
  workerVersion: string;
  outboxToken: string;
  outboxVersion: string;
};
type Operation = CheckpointOperation | DeadlineOperation;
type Authority =
  | {
      kind: 'WORKER';
      claim: SubmissionWorkerClaim;
      checkpoint: FinalizationRequirement;
    }
  | { kind: 'RECOVERY'; checkpoint: FinalizationRequirement }
  | DeadlineOperation;
export interface FinalizedSubmission {
  submissionId: string;
  verdict: SubmissionVerdict;
  runtimeMs: number | null;
  memoryKiB: number | null;
}
interface Decision {
  verdict: SubmissionVerdict;
  runtimeMs: number | null;
  memoryKiB: number | null;
  passed: number;
  code: string | null;
  accountable: boolean;
}
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');
function invalid(code: string): never {
  throw new JudgingAbort('INTEGRITY_CONFLICT', code);
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const system = (verdict: string) =>
  ['INTERNAL_ERROR', 'INFRASTRUCTURE_ERROR'].includes(verdict);

/** Derives from persisted results/attempts. Checkpoint claims never supply a verdict. */
export function deriveAuthoritativeSubmission(
  state: LockedJudgingState,
  expected: FinalizationRequirement | null,
  expired = false,
): Decision {
  if (
    !state.submission ||
    !isSubmissionPolicyEligible(
      state.submission.judging_schema_version,
      state.submission.output_policy_snapshot,
    )
  )
    throw new JudgingAbort('POLICY_INELIGIBLE', 'OUTPUT_POLICY_INELIGIBLE');
  validateManifest(state);
  const s = state.submission!;
  let runtimeMs: number | null = null,
    memoryKiB: number | null = null;
  const unresolved = state.tests.find((t) => t.verdict === 'NOT_RUN');
  let active = 0;
  for (const a of state.attempts) {
    const t = state.tests[a.ordinal];
    if (
      a.state === 'PERMANENT_FAILURE' &&
      a.failure_code === NOT_SENT_RETIRED
    ) {
      if (a.result_fingerprint || a.provider_submission_reference)
        invalid('RETIRED_ATTEMPT_EVIDENCE_CONFLICT');
      continue;
    }
    if (!['TERMINAL_CONFIRMED', 'PERMANENT_FAILURE'].includes(a.state)) {
      active++;
      if (
        active > 1 ||
        a.ordinal !== unresolved?.ordinal ||
        t.verdict !== 'NOT_RUN' ||
        a.result_fingerprint
      )
        invalid('ACTIVE_FINALIZATION_ATTEMPT_CONFLICT');
      if (
        ![
          'PREPARED',
          'NOT_SENT',
          'POTENTIALLY_ACCEPTED',
          'REFERENCE_PERSISTED',
          'AMBIGUOUS',
        ].includes(a.state)
      )
        invalid('ATTEMPT_STATE_INVALID');
      continue;
    }
    if (
      !a.result_fingerprint ||
      !/^[0-9a-f]{64}$/.test(a.result_fingerprint) ||
      !safeJudgingCode(a.failure_code)
    )
      invalid('FINALIZATION_EVIDENCE_MISSING');
    const identity = {
      submissionId: s.id,
      ordinal: a.ordinal,
      attemptId: a.id,
      providerAttemptId: a.provider_attempt_id,
    };
    if (a.state === 'PERMANENT_FAILURE') {
      if (
        !system(t.verdict) ||
        t.actual_output !== null ||
        t.runtime_ms !== null ||
        t.memory_kb !== null ||
        a.completed_at !== null
      )
        invalid('SYSTEM_RESULT_INCONSISTENT');
      if (
        resultFingerprint(
          identity,
          s.output_policy_snapshot!,
          s.output_comparison_snapshot!,
          systemTestDecision(
            a.failure_code!,
            t.verdict as 'INTERNAL_ERROR' | 'INFRASTRUCTURE_ERROR',
          ),
        ) !== a.result_fingerprint
      )
        invalid('SYSTEM_FINGERPRINT_CONFLICT');
      continue;
    }
    if (
      !a.intent_authorized_at ||
      !a.submitted_at ||
      !a.completed_at ||
      !validProviderReference(a.provider_submission_reference)
    )
      invalid('PROVIDER_RESULT_UNCONFIRMED');
    if (
      ![
        a.started_at,
        a.intent_authorized_at,
        a.submitted_at,
        a.completed_at,
      ].every(
        (value) => value instanceof Date && Number.isFinite(value.getTime()),
      ) ||
      a.intent_authorized_at < a.started_at ||
      a.submitted_at < a.intent_authorized_at ||
      a.completed_at < a.submitted_at ||
      a.completed_at > state.now
    )
      invalid('PROVIDER_RESULT_TIME_CONFLICT');
    const codes: Record<string, readonly string[]> = {
      ACCEPTED: ['PROVIDER_STATUS_3'],
      WRONG_ANSWER: ['PROVIDER_STATUS_3'],
      OUTPUT_LIMIT_EXCEEDED: ['PROVIDER_STATUS_3'],
      COMPILE_ERROR: ['PROVIDER_STATUS_6'],
      RUNTIME_ERROR: [7, 8, 9, 10, 11, 12, 14].map(
        (id) => 'PROVIDER_STATUS_' + id,
      ),
      TIME_LIMIT_EXCEEDED: ['PROVIDER_STATUS_5'],
      MEMORY_LIMIT_EXCEEDED: ['PROVIDER_STATUS_15'],
      INTERNAL_ERROR: ['PROVIDER_STATUS_13'],
      INFRASTRUCTURE_ERROR: ['OUTPUT_EVIDENCE_INVALID'],
    };
    if (!codes[t.verdict]?.includes(a.failure_code!))
      invalid('PROVIDER_VERDICT_CONFLICT');
    if (['ACCEPTED', 'WRONG_ANSWER'].includes(t.verdict)) {
      if (
        !validOutputText(t.actual_output) ||
        Buffer.byteLength(t.actual_output) >
          resolveOutputPolicy(s.output_policy_snapshot)!.maxActualBytes
      )
        invalid('ACTUAL_OUTPUT_INVALID');
      // Reconstruct only evidence actually retained. Other terminal stdout is
      // intentionally not stored, so its opaque fingerprint cannot be recomputed.
      const decision: PersistedTestDecision = {
        origin: 'TERMINAL',
        statusId: 3,
        comparisonBasis: hash(t.expected_output_snapshot),
        verdict: t.verdict as 'ACCEPTED' | 'WRONG_ANSWER',
        actualOutput: t.actual_output,
        runtimeMs: t.runtime_ms,
        memoryKiB: t.memory_kb,
        code: a.failure_code!,
        stdout: {
          kind: 'DECODED',
          bytes: Buffer.byteLength(t.actual_output!),
          sha256: hash(t.actual_output!),
          representation: 'ENCODED',
        },
      };
      const fingerprints = [
        resultFingerprint(
          identity,
          s.output_policy_snapshot!,
          s.output_comparison_snapshot!,
          decision,
        ),
      ];
      if (t.actual_output === '')
        fingerprints.push(
          resultFingerprint(
            identity,
            s.output_policy_snapshot!,
            s.output_comparison_snapshot!,
            {
              ...decision,
              stdout: {
                ...(decision.stdout as Extract<
                  PersistedTestDecision['stdout'],
                  { kind: 'DECODED' }
                >),
                representation: 'SUCCESSFUL_NULL_STDOUT',
              },
            },
          ),
        );
      if (!fingerprints.includes(a.result_fingerprint))
        invalid('TERMINAL_FINGERPRINT_CONFLICT');
    } else if (t.actual_output !== null)
      invalid('FAILURE_OUTPUT_NOT_PERMITTED');
    if (t.runtime_ms !== null)
      runtimeMs =
        runtimeMs === null ? t.runtime_ms : Math.max(runtimeMs, t.runtime_ms);
    if (t.memory_kb !== null)
      memoryKiB =
        memoryKiB === null ? t.memory_kb : Math.max(memoryKiB, t.memory_kb);
  }
  const derived = deriveFinalization(state);
  let verdict: SubmissionVerdict;
  if (derived) {
    if (active) invalid('RESOLVED_JUDGING_HAS_ACTIVE_ATTEMPT');
    if (
      expected &&
      (expected.reason !== derived.reason ||
        expected.ordinal !== derived.ordinal ||
        expected.code !== derived.code)
    )
      invalid('CHECKPOINT_RESULT_CONFLICT');
    verdict =
      derived.reason === 'ALL_ACCEPTED'
        ? SubmissionVerdict.ACCEPTED
        : (state.tests[derived.ordinal!]
            .verdict as unknown as SubmissionVerdict);
  } else {
    if (
      !expired ||
      !s.processing_deadline_at ||
      s.processing_deadline_at > state.now ||
      (expected &&
        (expected.reason !== 'SYSTEM_FAILURE' ||
          expected.code !== 'PROCESSING_DEADLINE_EXHAUSTED' ||
          expected.ordinal !== s.current_test_ordinal))
    )
      invalid('SYSTEM_DISPOSITION_UNCONFIRMED');
    if (
      s.status === 'QUEUED' &&
      (state.attempts.length ||
        s.passed_test_count !== 0 ||
        state.tests.some((t) => t.verdict !== 'NOT_RUN'))
    )
      invalid('QUEUED_JUDGING_STATE_CONFLICT');
    verdict = SubmissionVerdict.INFRASTRUCTURE_ERROR;
  }
  return {
    verdict,
    runtimeMs,
    memoryKiB,
    passed: state.tests.filter((t) => t.verdict === 'ACCEPTED').length,
    code: !derived
      ? 'PROCESSING_DEADLINE_EXHAUSTED'
      : verdict === SubmissionVerdict.ACCEPTED
        ? null
        : verdict,
    accountable: !system(verdict),
  };
}

@Injectable()
export class SubmissionFinalizationService {
  constructor(
    private readonly database: DataSource,
    @Inject(SUBMISSION_WORKER_CONFIG)
    private readonly config: SubmissionWorkerConfig,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  async recoverCheckpoint(
    submissionId: string,
  ): Promise<JudgingResult<FinalizedSubmission>> {
    assertRuntimePermission(this.runtime, 'SUBMIT_FINALIZE', this.database);
    if (!uuid.test(submissionId))
      return { kind: 'STATE_CONFLICT', code: 'FINALIZATION_ID_INVALID' };
    try {
      const rows = await submissionTransaction(
        this.database,
        (m) =>
          m.query(
            'SELECT s.*,o.last_error_code,o.last_error_message FROM submissions s LEFT JOIN submission_dispatch_outbox o ON o.submission_id=s.id WHERE s.id=$1',
            [submissionId],
          ),
        this.config,
      );
      const row = rows[0];
      if (
        !row ||
        !isSubmissionPolicyEligible(
          row.judging_schema_version,
          row.output_policy_snapshot,
        )
      )
        return { kind: 'POLICY_INELIGIBLE', code: 'OUTPUT_POLICY_INELIGIBLE' };
      if (row.status === 'COMPLETED')
        return {
          kind: 'EXISTING',
          value: {
            submissionId,
            verdict: row.verdict,
            runtimeMs: row.runtime_ms,
            memoryKiB: row.memory_kb,
          },
        };
      const saved =
        row.last_error_code === FINALIZATION_REQUIRED_CODE
          ? parseFinalization(row.last_error_message)
          : null;
      if (!saved)
        return {
          kind: 'STATE_CONFLICT',
          code: 'FINALIZATION_CHECKPOINT_MISSING',
        };
      return this.finalize({ kind: 'RECOVERY', checkpoint: saved });
    } catch (error) {
      return this.failure(error);
    }
  }

  finalizeWorker(claim: SubmissionWorkerClaim, saved: FinalizationRequirement) {
    return this.finalize({ kind: 'WORKER', claim, checkpoint: saved });
  }
  finalizeDeadline(authority: DeadlineResolutionAuthority) {
    return this.finalize({ ...authority, kind: 'DEADLINE' });
  }

  async finalize(
    authority: Authority,
  ): Promise<JudgingResult<FinalizedSubmission>> {
    assertRuntimePermission(this.runtime, 'SUBMIT_FINALIZE', this.database);
    let operation: Operation;
    if (authority.kind === 'DEADLINE') {
      if (
        !uuid.test(authority.submissionId) ||
        !uuid.test(authority.outboxToken) ||
        !/^\d{1,19}$/.test(authority.workerVersion) ||
        !/^[1-9][0-9]{0,18}$/.test(authority.outboxVersion)
      )
        return { kind: 'STATE_CONFLICT', code: 'DEADLINE_AUTHORITY_INVALID' };
      operation = {
        kind: 'DEADLINE',
        submissionId: authority.submissionId,
        workerVersion: authority.workerVersion,
        outboxToken: authority.outboxToken,
        outboxVersion: authority.outboxVersion,
      };
    } else {
      const saved = parseFinalization(authority.checkpoint);
      if (!saved)
        return {
          kind: 'STATE_CONFLICT',
          code: 'FINALIZATION_CHECKPOINT_INVALID',
        };
      operation = { kind: 'CHECKPOINT', checkpoint: saved };
    }
    const id =
      operation.kind === 'CHECKPOINT'
        ? operation.checkpoint.submissionId
        : operation.submissionId;
    try {
      return await submissionTransaction(
        this.database,
        async (manager) => {
          const parent = (
            await manager.query(
              'SELECT user_id,problem_id FROM submissions WHERE id=$1',
              [id],
            )
          )[0];
          if (!parent)
            throw new JudgingAbort('STATE_CONFLICT', 'SUBMISSION_MISSING');
          const quota = await lockExistingSubmissionQuota(
            manager,
            parent.user_id,
          );
          if (
            !(
              await manager.query(
                'SELECT id FROM problems WHERE id=$1 FOR UPDATE',
                [parent.problem_id],
              )
            ).length
          )
            invalid('PARENT_PROBLEM_MISSING');
          const state = await lockJudgingState(manager, id),
            s = state.submission!,
            o = state.outbox;
          if (
            !s ||
            s.id !== id ||
            s.user_id !== parent.user_id ||
            s.problem_id !== parent.problem_id
          )
            invalid('SUBMISSION_PARENT_CHANGED');
          if (
            !isSubmissionPolicyEligible(
              s.judging_schema_version,
              s.output_policy_snapshot,
            )
          )
            throw new JudgingAbort(
              'POLICY_INELIGIBLE',
              'OUTPUT_POLICY_INELIGIBLE',
            );
          if (!o || o.submission_id !== id || o.job_id !== id)
            invalid('FINALIZATION_OUTBOX_INVALID');
          if (s.status === 'COMPLETED')
            return this.existing(s, o.last_error_message, operation);
          requireOutstandingSubmissionQuota(quota, s.user_id, id);
          let receipt: Date | string | null = o.dispatched_at;
          if (authority.kind === 'DEADLINE') {
            if (
              !['QUEUED', 'RUNNING'].includes(s.status) ||
              !s.processing_deadline_at ||
              s.processing_deadline_at > state.now ||
              s.worker_claim_version !== authority.workerVersion ||
              o.state !== 'CLAIMED' ||
              o.claim_token !== authority.outboxToken ||
              o.claim_version !== authority.outboxVersion ||
              !o.lease_expires_at ||
              o.lease_expires_at <= state.now ||
              o.last_error_code !== 'RECOVERY_REDISPATCH_IN_PROGRESS'
            )
              throw new JudgingAbort(
                'OWNERSHIP_LOST',
                'DEADLINE_AUTHORITY_LOST',
              );
            let meta: any;
            try {
              meta = JSON.parse(o.last_error_message ?? 'null');
            } catch {
              invalid('RECOVERY_METADATA_INVALID');
            }
            if (
              !meta ||
              meta.workerVersion !== s.worker_claim_version ||
              !(
                meta.receiptAt === null ||
                (typeof meta.receiptAt === 'string' &&
                  Number.isFinite(Date.parse(meta.receiptAt)))
              )
            )
              invalid('RECOVERY_RECEIPT_INVALID');
            receipt = meta.receiptAt;
          } else {
            const saved = checkpoint(state);
            if (
              !saved ||
              !same(
                saved,
                operation.kind === 'CHECKPOINT' ? operation.checkpoint : null,
              ) ||
              s.status !== 'RUNNING' ||
              o.state !== 'DISPATCHED' ||
              !o.dispatched_at ||
              o.claim_token ||
              o.lease_expires_at
            )
              invalid('FINALIZATION_CHECKPOINT_CHANGED');
            if (authority.kind === 'WORKER') {
              if (
                authority.claim.submissionId !== id ||
                authority.claim.token !== s.worker_claim_token ||
                authority.claim.version !== s.worker_claim_version ||
                !s.lease_expires_at ||
                s.lease_expires_at <= state.now
              )
                throw new JudgingAbort(
                  'OWNERSHIP_LOST',
                  'FINALIZATION_OWNER_LOST',
                );
            } else if (
              s.lease_expires_at &&
              s.lease_expires_at > state.now &&
              s.processing_deadline_at! > state.now
            )
              throw new JudgingAbort(
                'OWNERSHIP_LOST',
                'FINALIZATION_OWNER_STILL_LIVE',
              );
          }
          const decision = deriveAuthoritativeSubmission(
            state,
            operation.kind === 'CHECKPOINT' ? operation.checkpoint : null,
            !!s.processing_deadline_at && s.processing_deadline_at <= state.now,
          );
          if (decision.accountable)
            await this.account(manager, state, decision);
          const now = (
            await manager.query('SELECT clock_timestamp() AS now')
          )[0].now as Date;
          if (s.created_at > now) invalid('SUBMISSION_CREATION_TIME_INVALID');
          if (
            authority.kind === 'DEADLINE' &&
            (!o.lease_expires_at || o.lease_expires_at <= now)
          )
            throw new JudgingAbort(
              'OWNERSHIP_LOST',
              'DEADLINE_RESOLUTION_EXPIRED',
            );
          if (
            authority.kind === 'WORKER' &&
            (!s.lease_expires_at || s.lease_expires_at <= now)
          )
            throw new JudgingAbort(
              'OWNERSHIP_LOST',
              'FINALIZATION_OWNER_EXPIRED',
            );
          const rows = await manager.query(
            `WITH finalized AS (UPDATE submissions SET status='COMPLETED',verdict=$2,runtime_ms=$3,memory_kb=$4,passed_test_count=$5,judge_message=$6,judged_at=$7,worker_claim_token=NULL,lease_expires_at=NULL,current_test_ordinal=NULL,updated_at=$7 WHERE id=$1 AND status=$8 AND worker_claim_version=$9 AND (NOT $10::boolean OR lease_expires_at>clock_timestamp()) RETURNING id) SELECT id FROM finalized`,
            [
              id,
              decision.verdict,
              decision.runtimeMs,
              decision.memoryKiB,
              decision.passed,
              decision.code,
              now,
              s.status,
              s.worker_claim_version,
              authority.kind === 'WORKER',
            ],
          );
          if (rows.length !== 1)
            throw new JudgingAbort(
              'OWNERSHIP_LOST',
              'FINALIZATION_STATE_CHANGED',
            );
          const terminalReceipt = JSON.stringify({
            version: 1,
            kind: 'FINALIZED',
            operation,
            verdict: decision.verdict,
          });
          const changed = await manager.query(
            `WITH resolved AS (UPDATE submission_dispatch_outbox SET state=$2,dispatched_at=CASE WHEN state='DISPATCHED' THEN dispatched_at ELSE $3::timestamptz END,abandoned_at=$4,claim_token=NULL,lease_expires_at=NULL,claim_version=claim_version+1,last_error_code=NULL,last_error_message=$5,updated_at=$6 WHERE id=$1 AND claim_version=$7 AND (NOT $8::boolean OR (state='CLAIMED' AND claim_token=$9::uuid AND lease_expires_at>clock_timestamp())) RETURNING id) SELECT id FROM resolved`,
            [
              o.id,
              receipt ? 'DISPATCHED' : 'ABANDONED',
              receipt,
              receipt ? null : now,
              terminalReceipt,
              now,
              o.claim_version,
              authority.kind === 'DEADLINE',
              authority.kind === 'DEADLINE' ? authority.outboxToken : null,
            ],
          );
          if (changed.length !== 1)
            throw new JudgingAbort(
              'OWNERSHIP_LOST',
              'FINALIZATION_OUTBOX_CHANGED',
            );
          await releaseOutstandingSubmissionQuota(manager, quota, id);
          return {
            kind: 'CONFIRMED' as const,
            value: {
              submissionId: id,
              verdict: decision.verdict,
              runtimeMs: decision.runtimeMs,
              memoryKiB: decision.memoryKiB,
            },
          };
        },
        this.config,
      );
    } catch (error) {
      if (isUncertainSubmissionTransaction(error)) {
        try {
          const rows = await submissionTransaction(
            this.database,
            (m) =>
              m.query(
                'SELECT s.*,o.last_error_message FROM submissions s JOIN submission_dispatch_outbox o ON o.submission_id=s.id WHERE s.id=$1',
                [id],
              ),
            this.config,
          );
          if (rows[0]?.status === 'COMPLETED')
            return this.existing(
              rows[0],
              rows[0].last_error_message,
              operation,
            );
        } catch (inspectionError) {
          if (inspectionError instanceof JudgingAbort)
            return this.failure(
              inspectionError,
            ); /* No replay on an unconfirmed commit. */
        }
      }
      return this.failure(error);
    }
  }

  private existing(
    s: any,
    message: string | null,
    operation: Operation,
  ): JudgingResult<FinalizedSubmission> {
    let receipt: any;
    try {
      receipt = JSON.parse(message ?? 'null');
    } catch {
      invalid('FINALIZATION_RECEIPT_INVALID');
    }
    if (
      receipt?.version !== 1 ||
      receipt.kind !== 'FINALIZED' ||
      !same(receipt.operation, operation) ||
      receipt.verdict !== s.verdict ||
      !s.judged_at ||
      s.worker_claim_token ||
      s.lease_expires_at
    )
      invalid('FINALIZATION_RECEIPT_CONFLICT');
    return {
      kind: 'EXISTING',
      value: {
        submissionId: s.id,
        verdict: s.verdict,
        runtimeMs: s.runtime_ms,
        memoryKiB: s.memory_kb,
      },
    };
  }

  private async account(
    manager: EntityManager,
    state: LockedJudgingState,
    decision: Decision,
  ): Promise<void> {
    const s = state.submission!;
    await manager.query(
      'INSERT INTO problem_stats(problem_id) VALUES($1) ON CONFLICT(problem_id) DO NOTHING',
      [s.problem_id],
    );
    await manager.query(
      'SELECT problem_id FROM problem_stats WHERE problem_id=$1 FOR UPDATE',
      [s.problem_id],
    );
    // A valid initial row needs one attempt; never insert an invalid zero-count placeholder.
    const initialized = await manager.query(
      `INSERT INTO user_problem_progress(user_id,problem_id,status,first_attempted_at,last_attempted_at,attempts_count) VALUES($1,$2,'ATTEMPTED',$3,$3,1) ON CONFLICT(user_id,problem_id) DO NOTHING RETURNING user_id`,
      [s.user_id, s.problem_id, s.created_at],
    );
    const progress = (
      await manager.query(
        'SELECT * FROM user_problem_progress WHERE user_id=$1 AND problem_id=$2 FOR UPDATE',
        [s.user_id, s.problem_id],
      )
    )[0];
    if (!progress) invalid('PROGRESS_INITIALIZATION_FAILED');
    const now = (await manager.query('SELECT clock_timestamp() AS now'))[0]
      .now as Date;
    if (s.created_at > now) invalid('SUBMISSION_CREATION_TIME_INVALID');
    const accepted = decision.verdict === SubmissionVerdict.ACCEPTED;
    const firstSolved = accepted && progress.status !== 'SOLVED';
    await manager.query(
      `UPDATE user_problem_progress SET attempts_count=attempts_count+$3,status=CASE WHEN status='SOLVED' OR $4 THEN 'SOLVED' ELSE 'ATTEMPTED' END,first_attempted_at=LEAST(first_attempted_at,$5),last_attempted_at=GREATEST(last_attempted_at,$5),accepted_submission_id=CASE WHEN $4 THEN COALESCE(accepted_submission_id,$6) ELSE accepted_submission_id END,solved_at=CASE WHEN $4 THEN COALESCE(solved_at,$7) ELSE solved_at END,updated_at=$7 WHERE user_id=$1 AND problem_id=$2`,
      [
        s.user_id,
        s.problem_id,
        initialized.length ? 0 : 1,
        accepted,
        s.created_at,
        s.id,
        now,
      ],
    );
    await manager.query(
      'UPDATE problem_stats SET submissions_count=submissions_count+1,accepted_count=accepted_count+$2,solved_users_count=solved_users_count+$3,updated_at=$4 WHERE problem_id=$1',
      [s.problem_id, accepted ? 1 : 0, firstSolved ? 1 : 0, now],
    );
  }

  private failure(error: unknown): JudgingResult<FinalizedSubmission> {
    if (error instanceof SubmissionQuotaIntegrityError)
      return { kind: 'INTEGRITY_CONFLICT', code: error.code };
    if (error instanceof JudgingAbort)
      return { kind: error.kind, code: error.code };
    return isUncertainSubmissionTransaction(error)
      ? { kind: 'COMMIT_UNCONFIRMED', code: 'FINALIZATION_COMMIT_UNCONFIRMED' }
      : {
          kind: 'DATABASE_UNAVAILABLE',
          code: 'FINALIZATION_DATABASE_UNAVAILABLE',
        };
  }
}
