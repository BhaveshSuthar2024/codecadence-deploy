import {
  lockJudgingState,
  requireJudgingAuthority,
  currentExecution,
  deriveFinalization,
  checkpoint,
  validateManifest,
  JudgingAbort,
  type LockedJudgingState,
} from './submission-judging.state.js';
import {
  FINALIZATION_REQUIRED_CODE,
  NOT_SENT_RETIRED,
  AMBIGUITY_WINDOW_MS,
  MAX_TEST_ATTEMPTS,
  safeJudgingCode,
  parseFinalization,
  type JudgingResult,
  type JudgingAttempt,
  type AttemptIdentity,
  type SenderIdentity,
  type FinalizationRequirement,
  type DeadlineResolutionAuthority,
  type CurrentExecution,
} from './submission-judging.contract.js';
import { inspectNonTransmission } from './judge0-submission.provider.js';
import { validProviderReference } from './submission-provider-decoder.js';
import {
  resultFingerprint,
  terminalTestDecision,
  systemTestDecision,
  type PersistedTestDecision,
} from './submission-result-fingerprint.js';
import type { SubmissionTerminalEvidence } from './submission-provider-result.js';
import {
  isSubmissionPolicyEligible,
  FINAL_STDOUT_512K_V1,
} from './submission-output-policy.js';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  workerRecoveryAuthorized,
  classifySubmissionAttempt,
} from './submission-recovery.js';
import {
  SUBMISSION_JOB_NAME,
  assertSubmissionJobPayload,
} from './submission.queue.js';
import {
  SUBMISSION_WORKER_CONFIG,
  type SubmissionWorkerConfig,
} from './submission-worker.config.js';
import {
  submissionTransaction,
  isRetryableSubmissionTransaction,
  isUncertainSubmissionTransaction,
  submissionDatabaseCode,
} from './submission-transaction.js';

export interface SubmissionDelivery {
  name: string;
  id: string;
  data: unknown;
}
export interface SubmissionWorkerClaim {
  submissionId: string;
  token: string;
  version: string;
}
export type WorkerRejection =
  | 'COMMIT_UNCONFIRMED'
  | 'FINALIZATION_REQUIRED'
  | 'INVALID_DELIVERY'
  | 'MISSING'
  | 'OUTPUT_POLICY_INELIGIBLE'
  | 'LEGACY'
  | 'TERMINAL'
  | 'OWNED'
  | 'EXPIRED_OWNERSHIP'
  | 'DEADLINE_EXPIRED'
  | 'OUTBOX_INCOMPATIBLE'
  | 'OUTBOX_NOT_READY'
  | 'RECOVERY_REQUIRED'
  | 'REPAIR_RESERVED'
  | 'BLOCKED_PROVIDER_ATTEMPT'
  | 'SESSION_LIMIT'
  | 'STALE_OWNER'
  | 'RECOVERY_NOT_AUTHORIZED'
  | 'RETRYABLE_DATABASE_FAILURE'
  | 'AMBIGUOUS_ACQUISITION'
  | 'DATABASE_FAILURE';
export type WorkerClaimOutcome =
  | {
      kind: 'ACQUIRED';
      claim: SubmissionWorkerClaim;
      leaseExpiresAt: Date;
      heartbeatAfterMs: number;
      mode:
        | 'EXECUTE'
        | 'WAIT_REFERENCE'
        | 'POLL_REFERENCE'
        | 'FINALIZATION_REQUIRED'
        | 'REINSPECT_REQUIRED';
      recoveredCommit: boolean;
      origin: 'INITIAL' | 'RESUME';
    }
  | { kind: WorkerRejection };
export type WorkerMutationOutcome =
  { kind: 'CONFIRMED'; leaseExpiresAt?: Date } | { kind: WorkerRejection };

interface SubmissionRow {
  id: string;
  status: string;
  judging_schema_version: number;
  output_policy_snapshot: string | null;
  worker_claim_token: string | null;
  worker_claim_version: string;
  lease_expires_at: Date | null;
  processing_deadline_at: Date;
  judge_started_at: Date | null;
  judge_job_id: string | null;
  judge_attempts: number;
  total_test_count: number;
}
interface OutboxRow {
  id: string;
  submission_id: string;
  job_id: string;
  state: string;
  claim_token: string | null;
  claim_version: string;
  lease_expires_at: Date | null;
  last_error_code: string | null;
  last_error_message: string | null;
  dispatched_at: Date | null;
  abandoned_at: Date | null;
  dispatch_attempts: number;
}
interface TestRow {
  ordinal: number;
  verdict: string;
}
interface AttemptRow {
  id: string;
  ordinal: number;
  attempt_number: number;
  state: string;
  provider_submission_reference: string | null;
  provider_attempt_id: string;
  intent_authorized_at: Date | null;
  failure_code: string | null;
  result_fingerprint: string | null;
  worker_claim_token: string;
  worker_claim_version: string;
}
const activeStates = ['PREPARED'];
const canonicalUuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function validSubmissionDelivery(delivery: SubmissionDelivery): boolean {
  try {
    assertSubmissionJobPayload(delivery?.data);
    return (
      delivery.name === SUBMISSION_JOB_NAME &&
      canonicalUuid.test(delivery.id) &&
      delivery.data.submissionId === delivery.id
    );
  } catch {
    return false;
  }
}

@Injectable()
export class SubmissionWorkerPersistence {
  constructor(
    private readonly database: DataSource,
    @Inject(SUBMISSION_WORKER_CONFIG)
    private readonly config: SubmissionWorkerConfig,
  ) {}

  claimInitial(delivery: SubmissionDelivery): Promise<WorkerClaimOutcome> {
    return this.acquire(delivery);
  }

  async claimDelivery(
    delivery: SubmissionDelivery,
  ): Promise<WorkerClaimOutcome> {
    if (!validSubmissionDelivery(delivery)) return { kind: 'INVALID_DELIVERY' };
    try {
      const row = await submissionTransaction(
        this.database,
        async (manager) =>
          (
            await manager.query(
              'SELECT status,worker_claim_token,worker_claim_version FROM submissions WHERE id=$1',
              [delivery.id],
            )
          )[0],
        this.config,
      );
      if (row?.status === 'RUNNING' && row.worker_claim_token)
        return this.transferExpired({
          delivery,
          expected: {
            submissionId: delivery.id,
            token: row.worker_claim_token,
            version: row.worker_claim_version,
          },
          recoveryAuthorized: true,
        });
      return this.claimInitial(delivery);
    } catch (error) {
      return this.databaseFailure(error);
    }
  }

  async terminalState(
    submissionId: string,
  ): Promise<'TERMINAL' | 'NONTERMINAL' | 'UNCONFIRMED'> {
    try {
      const rows = await submissionTransaction(
        this.database,
        (manager) =>
          manager.query(
            'SELECT status FROM submissions WHERE id=$1 AND judging_schema_version=1',
            [submissionId],
          ),
        this.config,
      );
      return rows[0]?.status === 'COMPLETED' ? 'TERMINAL' : 'NONTERMINAL';
    } catch {
      return 'UNCONFIRMED';
    }
  }

  /** Scheduling observation only; grants no ownership or permission to execute. */
  async deliveryDeferral(submissionId: string): Promise<number | null> {
    const rows = await submissionTransaction(
      this.database,
      (manager) =>
        manager.query(
          `SELECT s.judging_schema_version,s.output_policy_snapshot,s.status,s.processing_deadline_at,
       s.lease_expires_at,o.lease_expires_at AS dispatch_lease,clock_timestamp() AS now
       FROM submissions s LEFT JOIN submission_dispatch_outbox o ON o.submission_id=s.id WHERE s.id=$1`,
          [submissionId],
        ),
      this.config,
    );
    const row = rows[0];
    if (
      !row ||
      row.status === 'COMPLETED' ||
      !isSubmissionPolicyEligible(
        row.judging_schema_version,
        row.output_policy_snapshot,
      ) ||
      row.processing_deadline_at <= row.now
    )
      return null;
    const blocking = Math.max(
      row.lease_expires_at?.getTime() ?? 0,
      row.dispatch_lease?.getTime() ?? 0,
    );
    return Math.max(
      1000,
      Math.min(
        row.processing_deadline_at.getTime() - row.now.getTime() + 250,
        blocking - row.now.getTime() + 250,
      ),
    );
  }

  async reinspectProcessing(claim: SubmissionWorkerClaim): Promise<
    | {
        kind: 'CONFIRMED';
        mode:
          | 'EXECUTE'
          | 'POLL_REFERENCE'
          | 'WAIT_REFERENCE'
          | 'FINALIZATION_REQUIRED';
      }
    | { kind: WorkerRejection }
  > {
    const inspected = await this.loadCurrentExecution(claim);
    if (inspected.kind === 'FINALIZATION_REQUIRED')
      return { kind: 'CONFIRMED', mode: 'FINALIZATION_REQUIRED' };
    if (inspected.kind === 'CONFIRMED' || inspected.kind === 'EXISTING') {
      const a = inspected.value.attempt;
      return {
        kind: 'CONFIRMED',
        mode:
          a?.state === 'REFERENCE_PERSISTED'
            ? 'POLL_REFERENCE'
            : a && ['POTENTIALLY_ACCEPTED', 'AMBIGUOUS'].includes(a.state)
              ? 'WAIT_REFERENCE'
              : 'EXECUTE',
      };
    }
    return {
      kind:
        inspected.kind === 'POLICY_INELIGIBLE'
          ? 'OUTPUT_POLICY_INELIGIBLE'
          : inspected.kind === 'DEADLINE_EXHAUSTED'
            ? 'DEADLINE_EXPIRED'
            : inspected.kind === 'OWNERSHIP_LOST'
              ? 'STALE_OWNER'
              : 'RECOVERY_REQUIRED',
    };
  }

  transferExpired(input: {
    delivery: SubmissionDelivery;
    expected: SubmissionWorkerClaim;
    recoveryAuthorized: true;
  }): Promise<WorkerClaimOutcome> {
    if (
      input.recoveryAuthorized !== true ||
      input.expected.submissionId !== input.delivery.id
    )
      return Promise.resolve({ kind: 'RECOVERY_NOT_AUTHORIZED' });
    return this.acquire(input.delivery, input.expected);
  }

  private async acquire(
    delivery: SubmissionDelivery,
    previous?: SubmissionWorkerClaim,
  ): Promise<WorkerClaimOutcome> {
    if (!validSubmissionDelivery(delivery)) return { kind: 'INVALID_DELIVERY' };
    const token = randomUUID();
    try {
      return await submissionTransaction(
        this.database,
        async (manager) => {
          const s = (
            await manager.query<SubmissionRow[]>(
              'SELECT * FROM submissions WHERE id=$1 FOR UPDATE',
              [delivery.id],
            )
          )[0];
          if (!s) return { kind: 'MISSING' } as const;
          if (s.judging_schema_version !== 1)
            return { kind: 'LEGACY' } as const;
          if (s.status === 'COMPLETED') return { kind: 'TERMINAL' } as const;
          if (
            !isSubmissionPolicyEligible(
              s.judging_schema_version,
              s.output_policy_snapshot,
            )
          )
            return { kind: 'OUTPUT_POLICY_INELIGIBLE' } as const;
          const o = (
            await manager.query<OutboxRow[]>(
              'SELECT * FROM submission_dispatch_outbox WHERE submission_id=$1 FOR UPDATE',
              [s.id],
            )
          )[0];
          const tests = await manager.query<TestRow[]>(
            'SELECT ordinal,verdict FROM submission_test_results WHERE submission_id=$1 ORDER BY ordinal FOR UPDATE',
            [s.id],
          );
          const attempts = await manager.query<AttemptRow[]>(
            'SELECT * FROM submission_judge_attempts WHERE submission_id=$1 ORDER BY ordinal,attempt_number FOR UPDATE',
            [s.id],
          );
          const now = (
            await manager.query<{ now: Date }[]>(
              'SELECT clock_timestamp() AS now',
            )
          )[0].now;
          if (o?.last_error_code === FINALIZATION_REQUIRED_CODE)
            return { kind: 'FINALIZATION_REQUIRED' } as const;
          if (s.processing_deadline_at <= now)
            return { kind: 'DEADLINE_EXPIRED' } as const;
          if (!o || o.submission_id !== s.id || o.job_id !== s.id)
            return { kind: 'OUTBOX_INCOMPATIBLE' } as const;
          if (o.last_error_code === 'RECOVERY_REDISPATCH_IN_PROGRESS')
            return { kind: 'REPAIR_RESERVED' } as const;
          const durableRecovery =
            !!previous &&
            workerRecoveryAuthorized(
              o.last_error_code,
              o.last_error_message,
              s.worker_claim_version,
            );
          if (
            (o.last_error_code !== null &&
              o.last_error_code !== 'DISPATCH_UNCERTAIN' &&
              !durableRecovery) ||
            o.state === 'ABANDONED'
          )
            return { kind: 'RECOVERY_REQUIRED' } as const;
          const dispatched =
            o.state === 'DISPATCHED' &&
            (o.last_error_code === null || durableRecovery) &&
            o.abandoned_at === null &&
            o.dispatched_at !== null &&
            o.claim_token === null &&
            o.lease_expires_at === null &&
            BigInt(o.claim_version) > 0n &&
            o.dispatch_attempts > 0;
          const ordinary =
            o.state === 'CLAIMED' &&
            o.claim_token !== null &&
            o.lease_expires_at !== null &&
            o.lease_expires_at > now &&
            BigInt(o.claim_version) > 0n &&
            o.dispatch_attempts > 0;
          let resumeReceipt = false;
          if (durableRecovery && ordinary) {
            try {
              const meta = JSON.parse(o.last_error_message!);
              resumeReceipt =
                meta.resumeDelivery === true &&
                typeof meta.previousReceiptAt === 'string' &&
                Number.isFinite(new Date(meta.previousReceiptAt).getTime());
            } catch {
              /* Invalid durable receipt. */
            }
          }
          if (!dispatched && !ordinary)
            return { kind: 'OUTBOX_NOT_READY' } as const;
          if (s.status === 'RUNNING') {
            if (s.lease_expires_at && s.lease_expires_at > now)
              return { kind: 'OWNED' } as const;
            if (!previous) return { kind: 'EXPIRED_OWNERSHIP' } as const;
            if (
              s.worker_claim_token !== previous.token ||
              s.worker_claim_version !== previous.version
            )
              return { kind: 'STALE_OWNER' } as const;
            if (!dispatched && !resumeReceipt)
              return { kind: 'OUTBOX_NOT_READY' } as const;
            if (!durableRecovery)
              return { kind: 'RECOVERY_NOT_AUTHORIZED' } as const;
          } else if (
            s.status !== 'QUEUED' ||
            previous ||
            s.worker_claim_token !== null ||
            s.lease_expires_at !== null
          )
            return { kind: 'STALE_OWNER' } as const;
          if (s.judge_attempts >= this.config.maxSessions)
            return { kind: 'SESSION_LIMIT' } as const;
          if (
            tests.length !== s.total_test_count ||
            tests.some((test, index) => test.ordinal !== index)
          )
            return { kind: 'RECOVERY_REQUIRED' } as const;
          if (
            attempts.some(
              (a) =>
                classifySubmissionAttempt(a, tests[a.ordinal]?.verdict) ===
                'INTEGRITY_CONFLICT',
            )
          )
            return { kind: 'BLOCKED_PROVIDER_ATTEMPT' } as const;
          if (!previous && attempts.length)
            return { kind: 'BLOCKED_PROVIDER_ATTEMPT' } as const;
          if (
            attempts.some(
              (a) =>
                a.state === 'TERMINAL_CONFIRMED' &&
                tests[a.ordinal]?.verdict === 'NOT_RUN',
            )
          )
            return { kind: 'RECOVERY_REQUIRED' } as const;
          if (
            attempts.some(
              (a) =>
                activeStates.includes(a.state) &&
                (tests[a.ordinal]?.verdict !== 'NOT_RUN' ||
                  a.worker_claim_token !== s.worker_claim_token ||
                  a.worker_claim_version !== s.worker_claim_version),
            )
          )
            return { kind: 'RECOVERY_REQUIRED' } as const;
          const unresolved = tests.find((t) => t.verdict === 'NOT_RUN');
          const mustFinalize =
            tests.some((t) => !['ACCEPTED', 'NOT_RUN'].includes(t.verdict)) ||
            !unresolved;
          const mode = mustFinalize
            ? 'FINALIZATION_REQUIRED'
            : attempts.some((a) =>
                  ['POTENTIALLY_ACCEPTED', 'AMBIGUOUS'].includes(a.state),
                )
              ? 'WAIT_REFERENCE'
              : attempts.some((a) => a.state === 'REFERENCE_PERSISTED')
                ? 'POLL_REFERENCE'
                : 'EXECUTE';
          const rows = await manager.query<SubmissionRow[]>(
            `WITH owned AS (UPDATE submissions SET status='RUNNING',worker_claim_token=$2,
          worker_claim_version=worker_claim_version+1,judge_attempts=judge_attempts+1,
          judge_started_at=COALESCE(judge_started_at,$3),judge_job_id=id::text,
          lease_expires_at=LEAST(processing_deadline_at,$3::timestamptz+$4*interval '1 millisecond'),
          current_test_ordinal=$5,updated_at=clock_timestamp() WHERE id=$1 RETURNING *) SELECT * FROM owned`,
            [
              s.id,
              token,
              now,
              this.config.leaseMs,
              mustFinalize ? null : (unresolved?.ordinal ?? null),
            ],
          );
          const owned = rows[0];
          if (durableRecovery)
            await manager.query(
              'UPDATE submission_dispatch_outbox SET last_error_code=NULL,last_error_message=NULL,updated_at=clock_timestamp() WHERE id=$1',
              [o.id],
            );
          if (ordinary)
            await manager.query(
              `UPDATE submission_dispatch_outbox SET state='DISPATCHED',dispatched_at=$2,
          claim_token=NULL,lease_expires_at=NULL,last_error_code=NULL,last_error_message=NULL,updated_at=clock_timestamp()
          WHERE id=$1`,
              [o.id, now],
            );
          if (previous)
            await manager.query(
              `UPDATE submission_judge_attempts SET worker_claim_token=$2,worker_claim_version=$3,
          last_heartbeat_at=$4,updated_at=clock_timestamp() WHERE submission_id=$1 AND state=ANY($5::text[])`,
              [s.id, token, owned.worker_claim_version, now, activeStates],
            );
          return {
            kind: 'ACQUIRED',
            claim: {
              submissionId: s.id,
              token,
              version: owned.worker_claim_version,
            },
            leaseExpiresAt: owned.lease_expires_at!,
            heartbeatAfterMs: this.config.heartbeatMs,
            mode,
            recoveredCommit: false,
            origin: previous ? 'RESUME' : 'INITIAL',
          } as WorkerClaimOutcome;
        },
        this.config,
      );
    } catch (error) {
      if (isUncertainSubmissionTransaction(error)) {
        // Fresh connection/transaction: never reacquire ownership on an unknown commit outcome.
        try {
          const rows = await this.database.query(
            `SELECT s.worker_claim_version,s.lease_expires_at FROM submissions s JOIN submission_dispatch_outbox o ON o.submission_id=s.id
            WHERE s.id=$1 AND s.worker_claim_token=$2 AND s.status='RUNNING' AND s.judging_schema_version=1
              AND s.lease_expires_at>clock_timestamp() AND s.processing_deadline_at>clock_timestamp()
              AND o.last_error_code IS DISTINCT FROM 'RECOVERY_FINALIZATION_REQUIRED' AND o.state='DISPATCHED' AND o.job_id=s.id AND o.dispatched_at IS NOT NULL AND o.claim_token IS NULL AND o.lease_expires_at IS NULL`,
            [delivery.id, token],
          );
          if (rows.length)
            return {
              kind: 'ACQUIRED',
              claim: {
                submissionId: delivery.id,
                token,
                version: rows[0].worker_claim_version,
              },
              leaseExpiresAt: rows[0].lease_expires_at,
              heartbeatAfterMs: this.config.heartbeatMs,
              mode: 'REINSPECT_REQUIRED',
              recoveredCommit: true,
              origin: previous ? 'RESUME' : 'INITIAL',
            };
        } catch {
          /* No authoritative outcome: caller must stop. */
        }
        return { kind: 'AMBIGUOUS_ACQUISITION' };
      }
      return this.databaseFailure(error);
    }
  }

  async inspectOwnership(
    claim: SubmissionWorkerClaim,
  ): Promise<WorkerMutationOutcome> {
    return this.fenced(claim, async () => ({ kind: 'CONFIRMED' }));
  }

  async heartbeat(
    claim: SubmissionWorkerClaim,
  ): Promise<WorkerMutationOutcome> {
    return this.fenced(claim, async (manager) => {
      const rows = await manager.query<{ lease_expires_at: Date }[]>(
        `WITH renewed AS (UPDATE submissions SET
        lease_expires_at=LEAST(processing_deadline_at,clock_timestamp()+$4*interval '1 millisecond')
        WHERE id=$1 AND worker_claim_token=$2 AND worker_claim_version=$3 AND judging_schema_version=1 AND status='RUNNING'
          AND lease_expires_at>clock_timestamp() AND processing_deadline_at>clock_timestamp() RETURNING lease_expires_at) SELECT * FROM renewed`,
        [claim.submissionId, claim.token, claim.version, this.config.leaseMs],
      );
      return rows.length
        ? { kind: 'CONFIRMED', leaseExpiresAt: rows[0].lease_expires_at }
        : { kind: 'STALE_OWNER' };
    });
  }

  async authorizeProviderIntent(
    claim: SubmissionWorkerClaim,
    attemptId: string,
  ): Promise<WorkerMutationOutcome> {
    if (!canonicalUuid.test(attemptId)) return { kind: 'INVALID_DELIVERY' };
    return this.fenced(claim, async (manager) => {
      // Locked submission authority is already confirmed by fenced(). A historical
      // persistence upgrade must never mint provider intent.
      const policy = await manager.query(
        'SELECT judging_schema_version,output_policy_snapshot FROM submissions WHERE id=$1',
        [claim.submissionId],
      );
      if (
        !policy.length ||
        !isSubmissionPolicyEligible(
          policy[0].judging_schema_version,
          policy[0].output_policy_snapshot,
        )
      )
        return { kind: 'OUTPUT_POLICY_INELIGIBLE' };
      const outbox = await manager.query(
        'SELECT last_error_code FROM submission_dispatch_outbox WHERE submission_id=$1 FOR UPDATE',
        [claim.submissionId],
      );
      if (!outbox.length) return { kind: 'OUTBOX_INCOMPATIBLE' };
      if (outbox[0]?.last_error_code === FINALIZATION_REQUIRED_CODE)
        return { kind: 'FINALIZATION_REQUIRED' };
      // Result rows precede attempt rows, even for a single-attempt mutation.
      await manager.query(
        'SELECT ordinal FROM submission_test_results WHERE submission_id=$1 ORDER BY ordinal FOR UPDATE',
        [claim.submissionId],
      );
      const rows = await manager.query(
        `WITH intent AS (UPDATE submission_judge_attempts a SET state='POTENTIALLY_ACCEPTED',intent_authorized_at=clock_timestamp(),last_heartbeat_at=clock_timestamp(),updated_at=clock_timestamp()
        FROM submissions s WHERE a.id=$4 AND a.submission_id=s.id AND s.id=$1
          AND a.worker_claim_token=$2 AND a.worker_claim_version=$3 AND a.state='PREPARED' AND a.intent_authorized_at IS NULL
          AND s.status='RUNNING' AND s.judging_schema_version=1 AND s.output_policy_snapshot='${FINAL_STDOUT_512K_V1}' AND s.worker_claim_token=$2 AND s.worker_claim_version=$3
          AND s.lease_expires_at>clock_timestamp() AND s.processing_deadline_at>clock_timestamp()
          AND a.ordinal=s.current_test_ordinal AND EXISTS(SELECT 1 FROM submission_test_results t WHERE t.submission_id=s.id AND t.ordinal=a.ordinal AND t.verdict='NOT_RUN')
        RETURNING a.id) SELECT id FROM intent`,
        [claim.submissionId, claim.token, claim.version, attemptId],
      );
      return rows.length
        ? { kind: 'CONFIRMED' }
        : { kind: 'BLOCKED_PROVIDER_ATTEMPT' };
    });
  }

  private readJudgingEvidence(
    sql: string,
    parameters: unknown[],
  ): Promise<any[]> {
    return submissionTransaction(
      this.database,
      (manager) => manager.query(sql, parameters),
      this.config,
    );
  }
  private async judging<T>(
    claim: SubmissionWorkerClaim,
    operation: (
      manager: EntityManager,
      state: LockedJudgingState,
    ) => Promise<JudgingResult<T>>,
  ): Promise<JudgingResult<T>> {
    if (
      !canonicalUuid.test(claim.submissionId) ||
      !canonicalUuid.test(claim.token) ||
      !/^[1-9][0-9]{0,18}$/.test(claim.version) ||
      BigInt(claim.version) > 9223372036854775807n
    )
      return { kind: 'OWNERSHIP_LOST', code: 'INVALID_CLAIM' };
    try {
      return await submissionTransaction(
        this.database,
        async (manager) => {
          const state = await lockJudgingState(manager, claim.submissionId);
          requireJudgingAuthority(state, claim);
          const result = await operation(manager, state);
          // Final logical authority check: expiry during any intermediate write rolls everything back.
          const rows = await manager.query(
            "SELECT processing_deadline_at,lease_expires_at,clock_timestamp() AS now FROM submissions WHERE id=$1 AND status='RUNNING' AND worker_claim_token=$2 AND worker_claim_version=$3",
            [claim.submissionId, claim.token, claim.version],
          );
          if (
            !rows.length ||
            !rows[0].lease_expires_at ||
            rows[0].lease_expires_at <= rows[0].now
          )
            throw new JudgingAbort('OWNERSHIP_LOST', 'WORKER_AUTHORITY_LOST');
          if (rows[0].processing_deadline_at <= rows[0].now)
            throw new JudgingAbort(
              'DEADLINE_EXHAUSTED',
              'PROCESSING_DEADLINE_EXHAUSTED',
            );
          return result;
        },
        this.config,
      );
    } catch (error) {
      return this.judgingFailure(error);
    }
  }
  private judgingFailure(error: unknown): {
    kind:
      | 'OWNERSHIP_LOST'
      | 'POLICY_INELIGIBLE'
      | 'DEADLINE_EXHAUSTED'
      | 'STATE_CONFLICT'
      | 'INTEGRITY_CONFLICT'
      | 'COMMIT_UNCONFIRMED'
      | 'DATABASE_UNAVAILABLE';
    code: string;
  } {
    if (error instanceof JudgingAbort)
      return { kind: error.kind, code: error.code };
    if (isUncertainSubmissionTransaction(error))
      return {
        kind: 'COMMIT_UNCONFIRMED',
        code: 'DATABASE_COMMIT_UNCONFIRMED',
      };
    if (submissionDatabaseCode(error) === '23505')
      return { kind: 'INTEGRITY_CONFLICT', code: 'DURABLE_IDENTITY_CONFLICT' };
    return {
      kind: 'DATABASE_UNAVAILABLE',
      code: 'JUDGING_DATABASE_UNAVAILABLE',
    };
  }
  private exactAttempt(
    state: LockedJudgingState,
    input: AttemptIdentity,
  ): JudgingAttempt {
    const a = state.attempts.find((x) => x.id === input.attemptId);
    if (
      !a ||
      a.submission_id !== input.submissionId ||
      a.submission_id !== state.submission?.id ||
      a.ordinal !== input.ordinal ||
      a.provider_attempt_id !== input.providerAttemptId
    )
      throw new JudgingAbort('STATE_CONFLICT', 'ATTEMPT_IDENTITY_CONFLICT');
    return a;
  }
  private blockedCheckpoint<T>(
    state: LockedJudgingState,
  ): JudgingResult<T> | null {
    const saved = checkpoint(state);
    return saved ? { kind: 'FINALIZATION_REQUIRED', requirement: saved } : null;
  }
  async loadCurrentExecution(
    claim: SubmissionWorkerClaim,
  ): Promise<JudgingResult<CurrentExecution>> {
    return this.judging(claim, async (_manager, state) => {
      const saved = this.blockedCheckpoint<CurrentExecution>(state);
      if (saved) return saved;
      const derived = deriveFinalization(state);
      if (derived)
        return {
          kind: 'FINALIZATION_REQUIRED',
          requirement: {
            version: 1,
            submissionId: claim.submissionId,
            generation: claim.version,
            ...derived,
          },
        };
      return { kind: 'CONFIRMED', value: currentExecution(state, claim) };
    });
  }
  async prepareAttempt(
    claim: SubmissionWorkerClaim,
    input: {
      ordinal: number;
      preparationId: string;
      providerAttemptId: string;
    },
  ): Promise<JudgingResult<JudgingAttempt>> {
    if (
      !canonicalUuid.test(input.preparationId) ||
      !canonicalUuid.test(input.providerAttemptId)
    )
      return { kind: 'STATE_CONFLICT', code: 'INVALID_PREPARATION_ID' };
    const result = await this.judging<JudgingAttempt>(
      claim,
      async (manager, state) => {
        const saved = this.blockedCheckpoint<JudgingAttempt>(state);
        if (saved) return saved;
        const plan = currentExecution(state, claim);
        if (plan.ordinal !== input.ordinal)
          throw new JudgingAbort('STATE_CONFLICT', 'ORDINAL_CHANGED');
        if (plan.attempt) {
          if (
            plan.attempt.state === 'PREPARED' &&
            plan.attempt.worker_claim_token === claim.token &&
            plan.attempt.worker_claim_version === claim.version
          )
            return { kind: 'EXISTING', value: plan.attempt };
          throw new JudgingAbort(
            'STATE_CONFLICT',
            'EXISTING_ATTEMPT_MUST_RECOVER',
          );
        }
        return this.insertPrepared(manager, state, claim, input);
      },
    );
    if (result.kind !== 'COMMIT_UNCONFIRMED') return result;
    // Fresh authoritative read by the exact preallocated operation identity, never another insert.
    try {
      const rows = await this.readJudgingEvidence(
        "SELECT a.* FROM submission_judge_attempts a JOIN submissions s ON s.id=a.submission_id JOIN submission_test_results t ON t.submission_id=s.id AND t.ordinal=a.ordinal WHERE a.id=$1 AND a.provider_attempt_id=$2 AND a.submission_id=$3 AND a.ordinal=$4 AND a.state='PREPARED' AND s.worker_claim_token=$5 AND s.worker_claim_version=$6 AND s.status='RUNNING' AND s.judging_schema_version=1 AND s.output_policy_snapshot=$7 AND s.lease_expires_at>clock_timestamp() AND s.processing_deadline_at>clock_timestamp() AND t.verdict='NOT_RUN' AND s.current_test_ordinal=a.ordinal AND NOT EXISTS(SELECT 1 FROM submission_dispatch_outbox o WHERE o.submission_id=s.id AND o.last_error_code=$8)",
        [
          input.preparationId,
          input.providerAttemptId,
          claim.submissionId,
          input.ordinal,
          claim.token,
          claim.version,
          FINAL_STDOUT_512K_V1,
          FINALIZATION_REQUIRED_CODE,
        ],
      );
      if (rows.length) return { kind: 'EXISTING', value: rows[0] };
    } catch {
      /* Unconfirmed means stop, never another transmission. */
    }
    return result;
  }
  private async insertPrepared(
    manager: EntityManager,
    state: LockedJudgingState,
    claim: SubmissionWorkerClaim,
    input: {
      ordinal: number;
      preparationId: string;
      providerAttemptId: string;
    },
  ): Promise<JudgingResult<JudgingAttempt>> {
    const prior = state.attempts.filter((a) => a.ordinal === input.ordinal);
    if (
      prior.some(
        (a) =>
          a.state !== 'PERMANENT_FAILURE' ||
          a.failure_code !== NOT_SENT_RETIRED,
      )
    )
      throw new JudgingAbort(
        'STATE_CONFLICT',
        'ATTEMPT_REPLACEMENT_NOT_PROVEN_SAFE',
      );
    const number = 1 + Math.max(0, ...prior.map((a) => a.attempt_number));
    if (number > MAX_TEST_ATTEMPTS)
      return {
        kind: 'ATTEMPTS_EXHAUSTED',
        code: 'TEST_ATTEMPT_BUDGET_EXHAUSTED',
      };
    const rows = await manager.query<JudgingAttempt[]>(
      "INSERT INTO submission_judge_attempts(id,submission_id,ordinal,attempt_number,state,provider_attempt_id,worker_claim_token,worker_claim_version,started_at,last_heartbeat_at) VALUES($1,$2,$3,$4,'PREPARED',$5,$6,$7,$8,$8) RETURNING *",
      [
        input.preparationId,
        claim.submissionId,
        input.ordinal,
        number,
        input.providerAttemptId,
        claim.token,
        claim.version,
        state.now,
      ],
    );
    if (rows.length !== 1)
      throw new JudgingAbort(
        'INTEGRITY_CONFLICT',
        'PREPARATION_INSERT_UNCONFIRMED',
      );
    return { kind: 'CONFIRMED', value: rows[0] };
  }
  async recordNotTransmitted(
    claim: SubmissionWorkerClaim,
    evidence: unknown,
  ): Promise<JudgingResult<JudgingAttempt>> {
    const receipt = inspectNonTransmission(evidence);
    if (!receipt)
      return {
        kind: 'INTEGRITY_CONFLICT',
        code: 'NON_TRANSMISSION_EVIDENCE_UNTRUSTED',
      };
    return this.judging(claim, async (manager, state) => {
      const saved = this.blockedCheckpoint<JudgingAttempt>(state);
      if (saved) return saved;
      const plan = currentExecution(state, claim),
        a = this.exactAttempt(state, receipt.sender);
      if (
        a.ordinal !== plan.ordinal ||
        receipt.sender.senderToken !== claim.token ||
        receipt.sender.senderVersion !== claim.version ||
        a.worker_claim_token !== claim.token ||
        a.worker_claim_version !== claim.version
      )
        throw new JudgingAbort('OWNERSHIP_LOST', 'SENDER_AUTHORITY_LOST');
      if (a.state === 'NOT_SENT') return { kind: 'EXISTING', value: a };
      if (
        !['PREPARED', 'POTENTIALLY_ACCEPTED'].includes(a.state) ||
        a.provider_submission_reference
      )
        throw new JudgingAbort(
          'STATE_CONFLICT',
          'NON_TRANSMISSION_STATE_CONFLICT',
        );
      const rows = await manager.query<JudgingAttempt[]>(
        "WITH mutation AS (UPDATE submission_judge_attempts SET state='NOT_SENT',failure_code='TRANSPORT_CONFIRMED_NOT_SENT',last_heartbeat_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1 AND state=$2 AND provider_submission_reference IS NULL RETURNING *) SELECT * FROM mutation",
        [a.id, a.state],
      );
      return { kind: 'CONFIRMED', value: rows[0] };
    });
  }
  async retireNotSentAndPrepare(
    claim: SubmissionWorkerClaim,
    input: AttemptIdentity & {
      preparationId: string;
      replacementProviderAttemptId: string;
    },
  ): Promise<JudgingResult<JudgingAttempt>> {
    if (
      !canonicalUuid.test(input.preparationId) ||
      !canonicalUuid.test(input.replacementProviderAttemptId)
    )
      return { kind: 'STATE_CONFLICT', code: 'INVALID_PREPARATION_ID' };
    const result = await this.judging<JudgingAttempt>(
      claim,
      async (manager, state) => {
        const saved = this.blockedCheckpoint<JudgingAttempt>(state);
        if (saved) return saved;
        const plan = currentExecution(state, claim),
          old = this.exactAttempt(state, input);
        if (old.ordinal !== plan.ordinal)
          throw new JudgingAbort('STATE_CONFLICT', 'ORDINAL_CHANGED');
        const replacement = state.attempts.find(
          (a) => a.id === input.preparationId,
        );
        if (
          replacement &&
          replacement.ordinal === old.ordinal &&
          replacement.state === 'PREPARED' &&
          replacement.worker_claim_token === claim.token &&
          replacement.worker_claim_version === claim.version &&
          replacement.provider_attempt_id ===
            input.replacementProviderAttemptId &&
          old.state === 'PERMANENT_FAILURE' &&
          old.failure_code === NOT_SENT_RETIRED
        )
          return { kind: 'EXISTING', value: replacement };
        if (
          old.state !== 'NOT_SENT' ||
          old.provider_submission_reference ||
          old.failure_code !== 'TRANSPORT_CONFIRMED_NOT_SENT' ||
          old.ordinal !== plan.ordinal
        )
          throw new JudgingAbort(
            'STATE_CONFLICT',
            'NON_TRANSMISSION_NOT_ESTABLISHED',
          );
        if (old.attempt_number >= MAX_TEST_ATTEMPTS)
          return {
            kind: 'ATTEMPTS_EXHAUSTED',
            code: 'TEST_ATTEMPT_BUDGET_EXHAUSTED',
          };
        await manager.query(
          "UPDATE submission_judge_attempts SET state='PERMANENT_FAILURE',failure_code=$2,updated_at=clock_timestamp() WHERE id=$1 AND state='NOT_SENT'",
          [old.id, NOT_SENT_RETIRED],
        );
        old.state = 'PERMANENT_FAILURE';
        old.failure_code = NOT_SENT_RETIRED;
        return this.insertPrepared(manager, state, claim, {
          ordinal: input.ordinal,
          preparationId: input.preparationId,
          providerAttemptId: input.replacementProviderAttemptId,
        });
      },
    );
    if (result.kind !== 'COMMIT_UNCONFIRMED') return result;
    // prepareAttempt performs only a fresh read before any potential write; do NOT call it here.
    try {
      const rows = await this.readJudgingEvidence(
        "SELECT a.* FROM submission_judge_attempts a JOIN submissions s ON s.id=a.submission_id WHERE a.id=$1 AND a.submission_id=$2 AND a.ordinal=$3 AND a.provider_attempt_id=$4 AND a.state='PREPARED' AND s.worker_claim_token=$5 AND s.worker_claim_version=$6 AND s.status='RUNNING' AND s.judging_schema_version=1 AND s.output_policy_snapshot=$7 AND s.current_test_ordinal=a.ordinal AND s.lease_expires_at>clock_timestamp() AND s.processing_deadline_at>clock_timestamp() AND NOT EXISTS(SELECT 1 FROM submission_dispatch_outbox o WHERE o.submission_id=s.id AND o.last_error_code=$8)",
        [
          input.preparationId,
          claim.submissionId,
          input.ordinal,
          input.replacementProviderAttemptId,
          claim.token,
          claim.version,
          FINAL_STDOUT_512K_V1,
          FINALIZATION_REQUIRED_CODE,
        ],
      );
      if (rows.length) return { kind: 'EXISTING', value: rows[0] };
    } catch {
      /* No permission to send follows uncertainty. */
    }
    return result;
  }
  async persistProviderReference(
    claim: SubmissionWorkerClaim,
    input: SenderIdentity & { reference: string },
  ): Promise<JudgingResult<{ reference: string; resumable: boolean }>> {
    if (!validProviderReference(input.reference))
      return { kind: 'INTEGRITY_CONFLICT', code: 'REFERENCE_INVALID' };
    const result = await this.judging<{
      reference: string;
      resumable: boolean;
    }>(claim, async (manager, state) => {
      const saved = this.blockedCheckpoint<{
        reference: string;
        resumable: boolean;
      }>(state);
      if (saved) return saved;
      const plan = currentExecution(state, claim),
        a = this.exactAttempt(state, input);
      if (
        a.worker_claim_token !== input.senderToken ||
        a.worker_claim_version !== input.senderVersion ||
        input.senderToken !== claim.token ||
        input.senderVersion !== claim.version ||
        a.ordinal !== plan.ordinal
      )
        throw new JudgingAbort('OWNERSHIP_LOST', 'SENDER_AUTHORITY_LOST');
      if (a.provider_submission_reference) {
        if (a.provider_submission_reference !== input.reference)
          throw new JudgingAbort('INTEGRITY_CONFLICT', 'REFERENCE_CONFLICT');
        return {
          kind: 'EXISTING',
          value: {
            reference: input.reference,
            resumable: a.state === 'REFERENCE_PERSISTED',
          },
        };
      }
      if (
        !['POTENTIALLY_ACCEPTED', 'AMBIGUOUS'].includes(a.state) ||
        !a.intent_authorized_at
      )
        throw new JudgingAbort('STATE_CONFLICT', 'REFERENCE_WITHOUT_INTENT');
      if (
        state.now.getTime() >=
        a.intent_authorized_at.getTime() + AMBIGUITY_WINDOW_MS
      )
        throw new JudgingAbort('STATE_CONFLICT', 'AMBIGUITY_WINDOW_EXPIRED');
      await manager.query(
        "UPDATE submission_judge_attempts SET state='REFERENCE_PERSISTED',provider_submission_reference=$2,submitted_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1 AND provider_submission_reference IS NULL",
        [a.id, input.reference],
      );
      return {
        kind: 'CONFIRMED',
        value: { reference: input.reference, resumable: true },
      };
    });
    return result.kind === 'COMMIT_UNCONFIRMED'
      ? this.inspectReferenceCommit(input, result)
      : result;
  }
  private async inspectReferenceCommit(
    input: SenderIdentity & { reference: string },
    unconfirmed: JudgingResult<{ reference: string; resumable: boolean }>,
  ): Promise<JudgingResult<{ reference: string; resumable: boolean }>> {
    try {
      const rows = await this.readJudgingEvidence(
        'SELECT state FROM submission_judge_attempts WHERE id=$1 AND submission_id=$2 AND ordinal=$3 AND provider_attempt_id=$4 AND worker_claim_token=$5 AND worker_claim_version=$6 AND provider_submission_reference=$7',
        [
          input.attemptId,
          input.submissionId,
          input.ordinal,
          input.providerAttemptId,
          input.senderToken,
          input.senderVersion,
          input.reference,
        ],
      );
      if (rows.length)
        return {
          kind: 'EXISTING',
          value: { reference: input.reference, resumable: false },
        };
    } catch {
      /* Observation is not renewed authority. */
    }
    return unconfirmed;
  }
  async handoffLateReference(
    input: SenderIdentity & { reference: string },
  ): Promise<JudgingResult<{ reference: string; resumable: boolean }>> {
    if (!validProviderReference(input.reference))
      return { kind: 'INTEGRITY_CONFLICT', code: 'REFERENCE_INVALID' };
    let result: JudgingResult<{ reference: string; resumable: boolean }>;
    try {
      result = await submissionTransaction(
        this.database,
        async (manager) => {
          const state = await lockJudgingState(manager, input.submissionId),
            s = state.submission;
          if (
            !s ||
            !isSubmissionPolicyEligible(
              s.judging_schema_version,
              s.output_policy_snapshot,
            )
          )
            throw new JudgingAbort(
              'POLICY_INELIGIBLE',
              'OUTPUT_POLICY_INELIGIBLE',
            );
          const a = this.exactAttempt(state, input);
          if (
            !a.intent_authorized_at ||
            a.worker_claim_token !== input.senderToken ||
            a.worker_claim_version !== input.senderVersion
          )
            throw new JudgingAbort(
              'INTEGRITY_CONFLICT',
              'AUTHORIZED_SENDER_UNCONFIRMED',
            );
          if (a.provider_submission_reference) {
            if (a.provider_submission_reference !== input.reference)
              throw new JudgingAbort(
                'INTEGRITY_CONFLICT',
                'REFERENCE_CONFLICT',
              );
            return {
              kind: 'EXISTING' as const,
              value: { reference: input.reference, resumable: false },
            };
          }
          if (
            ![
              'POTENTIALLY_ACCEPTED',
              'AMBIGUOUS',
              'PERMANENT_FAILURE',
            ].includes(a.state) ||
            a.failure_code === NOT_SENT_RETIRED
          )
            throw new JudgingAbort(
              'STATE_CONFLICT',
              'LATE_REFERENCE_STATE_CONFLICT',
            );
          const resumable =
            a.state !== 'PERMANENT_FAILURE' &&
            s.status === 'RUNNING' &&
            !!s.processing_deadline_at &&
            s.processing_deadline_at > state.now &&
            state.now.getTime() <
              a.intent_authorized_at.getTime() + AMBIGUITY_WINDOW_MS &&
            state.tests[a.ordinal]?.verdict === 'NOT_RUN' &&
            !checkpoint(state);
          const next =
            a.state === 'PERMANENT_FAILURE'
              ? 'PERMANENT_FAILURE'
              : resumable
                ? 'REFERENCE_PERSISTED'
                : 'AMBIGUOUS';
          await manager.query(
            'UPDATE submission_judge_attempts SET provider_submission_reference=$2,state=$3,submitted_at=COALESCE(submitted_at,clock_timestamp()),updated_at=clock_timestamp() WHERE id=$1 AND state=$4 AND provider_submission_reference IS NULL AND provider_attempt_id=$5 AND worker_claim_token=$6 AND worker_claim_version=$7 AND intent_authorized_at IS NOT NULL',
            [
              a.id,
              input.reference,
              next,
              a.state,
              input.providerAttemptId,
              input.senderToken,
              input.senderVersion,
            ],
          );
          return {
            kind: 'CONFIRMED' as const,
            value: { reference: input.reference, resumable },
          };
        },
        this.config,
      );
    } catch (error) {
      result = this.judgingFailure(error);
    }
    return result.kind === 'COMMIT_UNCONFIRMED'
      ? this.inspectReferenceCommit(input, result)
      : result;
  }
  async recordAmbiguousAcceptance(
    claim: SubmissionWorkerClaim,
    input: AttemptIdentity,
  ): Promise<JudgingResult<{ until: Date; expired: boolean }>> {
    return this.judging(claim, async (manager, state) => {
      const saved = this.blockedCheckpoint<{ until: Date; expired: boolean }>(
        state,
      );
      if (saved) return saved;
      const plan = currentExecution(state, claim),
        a = this.exactAttempt(state, input);
      if (
        a.ordinal !== plan.ordinal ||
        !a.intent_authorized_at ||
        a.provider_submission_reference ||
        !['POTENTIALLY_ACCEPTED', 'AMBIGUOUS'].includes(a.state)
      )
        throw new JudgingAbort('STATE_CONFLICT', 'AMBIGUITY_STATE_CONFLICT');
      const until = new Date(
        Math.min(
          a.intent_authorized_at.getTime() + AMBIGUITY_WINDOW_MS,
          state.submission!.processing_deadline_at!.getTime(),
        ),
      );
      if (a.state === 'AMBIGUOUS')
        return {
          kind: 'EXISTING',
          value: { until, expired: until <= state.now },
        };
      await manager.query(
        "UPDATE submission_judge_attempts SET state='AMBIGUOUS',failure_code='ACCEPTANCE_UNCERTAIN',updated_at=clock_timestamp() WHERE id=$1 AND state='POTENTIALLY_ACCEPTED'",
        [a.id],
      );
      return {
        kind: 'CONFIRMED',
        value: { until, expired: until <= state.now },
      };
    });
  }
  async commitTerminalResult(
    claim: SubmissionWorkerClaim,
    input: AttemptIdentity & {
      reference: string;
      evidence: SubmissionTerminalEvidence;
    },
  ): Promise<
    JudgingResult<{
      fingerprint: string;
      verdict: string;
      nextOrdinal: number | null;
    }>
  > {
    let basis: {
      output_policy_snapshot: string;
      output_comparison_snapshot: 'EXACT' | 'TRIM_WHITESPACE';
      expected_output_snapshot: string;
    };
    let decision: PersistedTestDecision;
    try {
      const rows = await this.readJudgingEvidence(
        'SELECT s.output_policy_snapshot,s.output_comparison_snapshot,t.expected_output_snapshot FROM submissions s JOIN submission_test_results t ON t.submission_id=s.id WHERE s.id=$1 AND t.ordinal=$2',
        [claim.submissionId, input.ordinal],
      );
      if (rows.length !== 1)
        return { kind: 'INTEGRITY_CONFLICT', code: 'TEST_SNAPSHOT_MISSING' };
      basis = rows[0];
      decision = terminalTestDecision(
        basis.output_policy_snapshot,
        basis.output_comparison_snapshot,
        basis.expected_output_snapshot,
        input.evidence,
      );
    } catch (error) {
      return error instanceof Error &&
        error.message === 'Invalid terminal evidence.'
        ? { kind: 'INTEGRITY_CONFLICT', code: 'TERMINAL_EVIDENCE_INVALID' }
        : this.judgingFailure(error);
    }
    return this.commitJudgingDecision(claim, input, (state) => {
      const a = this.exactAttempt(state, input),
        s = state.submission!,
        t = state.tests[input.ordinal];
      if (
        !validProviderReference(input.reference) ||
        a.provider_submission_reference !== input.reference ||
        !a.intent_authorized_at ||
        !t ||
        s.output_policy_snapshot !== basis.output_policy_snapshot ||
        s.output_comparison_snapshot !== basis.output_comparison_snapshot ||
        t.expected_output_snapshot !== basis.expected_output_snapshot
      )
        throw new JudgingAbort(
          'INTEGRITY_CONFLICT',
          'TERMINAL_REFERENCE_CONFLICT',
        );
      return decision;
    });
  }

  async commitSystemFailure(
    claim: SubmissionWorkerClaim,
    input: AttemptIdentity & {
      code: string;
      verdict?: 'INTERNAL_ERROR' | 'INFRASTRUCTURE_ERROR';
    },
  ): Promise<
    JudgingResult<{
      fingerprint: string;
      verdict: string;
      nextOrdinal: number | null;
    }>
  > {
    if (!safeJudgingCode(input.code))
      return { kind: 'STATE_CONFLICT', code: 'DIAGNOSTIC_CODE_INVALID' };
    return this.commitJudgingDecision(claim, input, (state) => {
      const a = this.exactAttempt(state, input);
      if (
        (input.code === 'ACCEPTANCE_UNRESOLVED' && !a.intent_authorized_at) ||
        (a.intent_authorized_at &&
          !a.provider_submission_reference &&
          ['POTENTIALLY_ACCEPTED', 'AMBIGUOUS'].includes(a.state) &&
          state.now.getTime() <
            a.intent_authorized_at.getTime() + AMBIGUITY_WINDOW_MS)
      )
        throw new JudgingAbort('STATE_CONFLICT', 'AMBIGUITY_WINDOW_ACTIVE');
      return systemTestDecision(input.code, input.verdict);
    });
  }
  private async commitJudgingDecision(
    claim: SubmissionWorkerClaim,
    input: AttemptIdentity,
    make: (state: LockedJudgingState) => PersistedTestDecision,
  ): Promise<
    JudgingResult<{
      fingerprint: string;
      verdict: string;
      nextOrdinal: number | null;
    }>
  > {
    let expected: string | undefined;
    let expectedDecision: PersistedTestDecision | undefined;
    const result = await this.judging<{
      fingerprint: string;
      verdict: string;
      nextOrdinal: number | null;
    }>(claim, async (manager, state) => {
      const a = this.exactAttempt(state, input),
        s = state.submission!,
        t = state.tests[input.ordinal];
      validateManifest(state);
      const decision = make(state);
      expectedDecision = decision;
      const fingerprint = resultFingerprint(
        input,
        s.output_policy_snapshot!,
        s.output_comparison_snapshot!,
        decision,
      );
      expected = fingerprint;
      if (a.result_fingerprint) {
        if (
          a.result_fingerprint !== fingerprint ||
          !t ||
          t.verdict !== decision.verdict ||
          t.actual_output !== decision.actualOutput ||
          t.runtime_ms !== decision.runtimeMs ||
          t.memory_kb !== decision.memoryKiB
        )
          throw new JudgingAbort(
            'INTEGRITY_CONFLICT',
            'RESULT_FINGERPRINT_CONFLICT',
          );
        return {
          kind: 'EXISTING',
          value: {
            fingerprint,
            verdict: t.verdict,
            nextOrdinal: s.current_test_ordinal,
          },
        };
      }
      const saved = this.blockedCheckpoint<{
        fingerprint: string;
        verdict: string;
        nextOrdinal: number | null;
      }>(state);
      if (saved) return saved;
      const plan = currentExecution(state, claim);
      if (
        a.ordinal !== plan.ordinal ||
        a.state === 'TERMINAL_CONFIRMED' ||
        a.state === 'PERMANENT_FAILURE' ||
        (decision.origin === 'TERMINAL' && a.state !== 'REFERENCE_PERSISTED')
      )
        throw new JudgingAbort(
          'STATE_CONFLICT',
          'TERMINAL_COMMIT_STATE_CONFLICT',
        );
      await manager.query(
        "UPDATE submission_judge_attempts SET state=$2,result_fingerprint=$3,completed_at=CASE WHEN $2::varchar='TERMINAL_CONFIRMED' THEN clock_timestamp() ELSE NULL END,failure_code=$4,failure_message=NULL,updated_at=clock_timestamp() WHERE id=$1 AND result_fingerprint IS NULL",
        [
          a.id,
          decision.origin === 'TERMINAL'
            ? 'TERMINAL_CONFIRMED'
            : 'PERMANENT_FAILURE',
          fingerprint,
          decision.code,
        ],
      );
      const updated = await manager.query(
        "WITH mutation AS (UPDATE submission_test_results SET verdict=$3,actual_output=$4,runtime_ms=$5,memory_kb=$6 WHERE submission_id=$1 AND ordinal=$2 AND verdict='NOT_RUN' RETURNING ordinal) SELECT * FROM mutation",
        [
          s.id,
          a.ordinal,
          decision.verdict,
          decision.actualOutput,
          decision.runtimeMs,
          decision.memoryKiB,
        ],
      );
      if (updated.length !== 1)
        throw new JudgingAbort(
          'INTEGRITY_CONFLICT',
          'TEST_RESULT_ALREADY_RESOLVED',
        );
      a.state =
        decision.origin === 'TERMINAL'
          ? 'TERMINAL_CONFIRMED'
          : 'PERMANENT_FAILURE';
      a.result_fingerprint = fingerprint;
      Object.assign(t, {
        verdict: decision.verdict,
        actual_output: decision.actualOutput,
        runtime_ms: decision.runtimeMs,
        memory_kb: decision.memoryKiB,
      });
      s.passed_test_count =
        (s.passed_test_count ?? 0) + (decision.verdict === 'ACCEPTED' ? 1 : 0);
      const next =
        decision.verdict === 'ACCEPTED'
          ? (state.tests.find((test) => test.verdict === 'NOT_RUN')?.ordinal ??
            null)
          : null;
      await manager.query(
        "UPDATE submissions SET passed_test_count=passed_test_count+$4,current_test_ordinal=$5,updated_at=clock_timestamp() WHERE id=$1 AND worker_claim_token=$2 AND worker_claim_version=$3 AND status='RUNNING' AND lease_expires_at>clock_timestamp() AND processing_deadline_at>clock_timestamp()",
        [
          s.id,
          claim.token,
          claim.version,
          decision.verdict === 'ACCEPTED' ? 1 : 0,
          next,
        ],
      );
      const final = deriveFinalization(state);
      if (final)
        await this.writeFinalization(manager, state, {
          version: 1,
          submissionId: s.id,
          generation: claim.version,
          ...final,
        });
      return {
        kind: 'CONFIRMED',
        value: { fingerprint, verdict: decision.verdict, nextOrdinal: next },
      };
    });
    if (result.kind !== 'COMMIT_UNCONFIRMED' || !expected || !expectedDecision)
      return result;
    try {
      const rows = await this.readJudgingEvidence(
        "SELECT a.result_fingerprint,t.verdict,s.current_test_ordinal FROM submission_judge_attempts a JOIN submission_test_results t ON t.submission_id=a.submission_id AND t.ordinal=a.ordinal JOIN submissions s ON s.id=a.submission_id WHERE a.id=$1 AND a.provider_attempt_id=$2 AND a.submission_id=$3 AND a.ordinal=$4 AND a.result_fingerprint=$5 AND a.state IN ('TERMINAL_CONFIRMED','PERMANENT_FAILURE') AND t.verdict=$6 AND t.actual_output IS NOT DISTINCT FROM $7::text AND t.runtime_ms IS NOT DISTINCT FROM $8::integer AND t.memory_kb IS NOT DISTINCT FROM $9::integer",
        [
          input.attemptId,
          input.providerAttemptId,
          input.submissionId,
          input.ordinal,
          expected,
          expectedDecision.verdict,
          expectedDecision.actualOutput,
          expectedDecision.runtimeMs,
          expectedDecision.memoryKiB,
        ],
      );
      if (rows.length)
        return {
          kind: 'EXISTING',
          value: {
            fingerprint: expected,
            verdict: rows[0].verdict,
            nextOrdinal: rows[0].current_test_ordinal,
          },
        };
    } catch {
      /* No authoritative outcome, stop without another execution. */
    }
    return result;
  }
  private async writeFinalization(
    manager: EntityManager,
    state: LockedJudgingState,
    requirement: FinalizationRequirement,
  ): Promise<void> {
    const normalized = parseFinalization(requirement);
    if (!normalized)
      throw new JudgingAbort(
        'INTEGRITY_CONFLICT',
        'FINALIZATION_METADATA_INVALID',
      );
    const saved = checkpoint(state);
    if (saved) {
      if (JSON.stringify(saved) !== JSON.stringify(normalized))
        throw new JudgingAbort(
          'INTEGRITY_CONFLICT',
          'FINALIZATION_CHECKPOINT_CONFLICT',
        );
      return;
    }
    const o = state.outbox;
    if (
      !o ||
      o.job_id !== state.submission!.id ||
      o.state !== 'DISPATCHED' ||
      !o.dispatched_at ||
      o.claim_token ||
      o.lease_expires_at
    )
      throw new JudgingAbort(
        'STATE_CONFLICT',
        'FINALIZATION_OUTBOX_UNAVAILABLE',
      );
    const rows = await manager.query(
      "WITH mutation AS (UPDATE submission_dispatch_outbox SET last_error_code=$2,last_error_message=$3,claim_version=claim_version+1,updated_at=clock_timestamp() WHERE id=$1 AND state='DISPATCHED' AND claim_token IS NULL AND lease_expires_at IS NULL AND claim_version=$4 AND last_error_code IS DISTINCT FROM $2 RETURNING id) SELECT * FROM mutation",
      [
        o.id,
        FINALIZATION_REQUIRED_CODE,
        JSON.stringify(normalized),
        o.claim_version,
      ],
    );
    if (!rows.length)
      throw new JudgingAbort('STATE_CONFLICT', 'FINALIZATION_OUTBOX_CHANGED');
    await manager.query(
      'UPDATE submissions SET current_test_ordinal=NULL WHERE id=$1',
      [state.submission!.id],
    );
  }
  async requestFinalization(
    claim: SubmissionWorkerClaim,
    input: {
      reason: FinalizationRequirement['reason'];
      ordinal: number | null;
      code: string;
    },
  ): Promise<JudgingResult<undefined>> {
    if (
      !parseFinalization({
        version: 1,
        submissionId: claim.submissionId,
        generation: claim.version,
        ...input,
      })
    )
      return { kind: 'STATE_CONFLICT', code: 'FINALIZATION_REQUEST_INVALID' };
    return this.judging(claim, async (manager, state) => {
      const derived = deriveFinalization(state);
      if (
        derived &&
        (derived.reason !== input.reason || derived.ordinal !== input.ordinal)
      )
        throw new JudgingAbort(
          'STATE_CONFLICT',
          'FINALIZATION_REASON_CONFLICT',
        );
      if (!derived && input.reason !== 'SYSTEM_FAILURE')
        throw new JudgingAbort('STATE_CONFLICT', 'JUDGING_NOT_FINISHED');
      const requirement: FinalizationRequirement = {
        version: 1,
        submissionId: claim.submissionId,
        generation: claim.version,
        ...input,
      };
      await this.writeFinalization(manager, state, requirement);
      return { kind: 'FINALIZATION_REQUIRED', requirement };
    });
  }
  async resolveExpiredDeadline(
    authority: DeadlineResolutionAuthority,
  ): Promise<JudgingResult<undefined>> {
    try {
      return await submissionTransaction(
        this.database,
        async (manager) => {
          const state = await lockJudgingState(manager, authority.submissionId),
            s = state.submission,
            o = state.outbox;
          if (
            !s ||
            !isSubmissionPolicyEligible(
              s.judging_schema_version,
              s.output_policy_snapshot,
            )
          )
            throw new JudgingAbort(
              'POLICY_INELIGIBLE',
              'OUTPUT_POLICY_INELIGIBLE',
            );
          const saved = checkpoint(state);
          if (saved)
            return {
              kind: 'FINALIZATION_REQUIRED' as const,
              requirement: saved,
            };
          if (s.status !== 'RUNNING')
            throw new JudgingAbort(
              'STATE_CONFLICT',
              'QUEUED_DEADLINE_REQUIRES_FINALIZER',
            );
          if (
            !s.processing_deadline_at ||
            s.processing_deadline_at > state.now ||
            s.worker_claim_version !== authority.workerVersion ||
            !o ||
            o.state !== 'CLAIMED' ||
            o.claim_token !== authority.outboxToken ||
            o.claim_version !== authority.outboxVersion ||
            o.last_error_code !== 'RECOVERY_REDISPATCH_IN_PROGRESS' ||
            !o.lease_expires_at ||
            o.lease_expires_at <= state.now
          )
            throw new JudgingAbort(
              'OWNERSHIP_LOST',
              'DEADLINE_RESOLUTION_AUTHORITY_INVALID',
            );
          let receipt: string | undefined;
          try {
            receipt = JSON.parse(o.last_error_message ?? 'null')?.receiptAt;
          } catch {
            /* reject invalid recovery metadata */
          }
          if (
            typeof receipt !== 'string' ||
            !Number.isFinite(Date.parse(receipt))
          )
            throw new JudgingAbort(
              'INTEGRITY_CONFLICT',
              'RECOVERY_RECEIPT_INVALID',
            );
          const derived = deriveFinalization(state) ?? {
            reason: 'SYSTEM_FAILURE' as const,
            ordinal: s.current_test_ordinal,
            code: 'PROCESSING_DEADLINE_EXHAUSTED',
          };
          const requirement: FinalizationRequirement = {
            version: 1,
            submissionId: s.id,
            generation: s.worker_claim_version,
            ...derived,
          };
          const changed = await manager.query(
            "WITH mutation AS (UPDATE submission_dispatch_outbox SET state='DISPATCHED',dispatched_at=$2,claim_token=NULL,lease_expires_at=NULL,claim_version=claim_version+1,last_error_code=$3,last_error_message=$4,updated_at=clock_timestamp() WHERE id=$1 AND claim_token=$5 AND claim_version=$6 AND state='CLAIMED' AND lease_expires_at>clock_timestamp() AND last_error_code='RECOVERY_REDISPATCH_IN_PROGRESS' RETURNING id) SELECT * FROM mutation",
            [
              o.id,
              new Date(receipt),
              FINALIZATION_REQUIRED_CODE,
              JSON.stringify(requirement),
              authority.outboxToken,
              authority.outboxVersion,
            ],
          );
          if (changed.length !== 1)
            throw new JudgingAbort(
              'OWNERSHIP_LOST',
              'DEADLINE_RESOLUTION_AUTHORITY_LOST',
            );
          // No lease renewal, submission status change, test rewrite or provider-state erasure.
          return { kind: 'FINALIZATION_REQUIRED' as const, requirement };
        },
        this.config,
      );
    } catch (error) {
      return this.judgingFailure(error);
    }
  }
  private async fenced(
    claim: SubmissionWorkerClaim,
    operation: (manager: EntityManager) => Promise<WorkerMutationOutcome>,
  ): Promise<WorkerMutationOutcome> {
    if (
      !canonicalUuid.test(claim.submissionId) ||
      !canonicalUuid.test(claim.token) ||
      !/^[1-9][0-9]{0,18}$/.test(claim.version) ||
      BigInt(claim.version) > 9223372036854775807n
    )
      return { kind: 'STALE_OWNER' };
    try {
      return await submissionTransaction(
        this.database,
        async (manager) => {
          const rows = await manager.query(
            `SELECT id FROM submissions WHERE id=$1 AND judging_schema_version=1 AND status='RUNNING'
          AND worker_claim_token=$2 AND worker_claim_version=$3 AND lease_expires_at>clock_timestamp()
          AND processing_deadline_at>clock_timestamp() FOR UPDATE`,
            [claim.submissionId, claim.token, claim.version],
          );
          if (!rows.length) return { kind: 'STALE_OWNER' };
          const valid = await manager.query(
            `SELECT id FROM submissions WHERE id=$1 AND lease_expires_at>clock_timestamp() AND processing_deadline_at>clock_timestamp()`,
            [claim.submissionId],
          );
          if (!valid.length) return { kind: 'STALE_OWNER' };
          return operation(manager);
        },
        this.config,
      );
    } catch (error) {
      return isUncertainSubmissionTransaction(error)
        ? { kind: 'COMMIT_UNCONFIRMED' }
        : this.databaseFailure(error);
    }
  }

  private databaseFailure(error: unknown): {
    kind: 'RETRYABLE_DATABASE_FAILURE' | 'DATABASE_FAILURE';
  } {
    return {
      kind:
        isRetryableSubmissionTransaction(error) ||
        ['55P03', '57014', 'ECONNREFUSED'].includes(
          submissionDatabaseCode(error) ?? '',
        )
          ? 'RETRYABLE_DATABASE_FAILURE'
          : 'DATABASE_FAILURE',
    };
  }
}
