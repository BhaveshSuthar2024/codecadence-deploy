import { isSubmissionPolicyEligible } from './submission-output-policy.js';
import { SubmissionWorkerPersistence } from './submission-worker.persistence.js';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { SubmissionFinalizationService } from './submission-finalization.service.js';
import { DataSource } from 'typeorm';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import {
  SubmissionQueueService,
  type SubmissionQueueObservation,
} from './submission.queue.js';
import {
  submissionTransaction,
  isUncertainSubmissionTransaction,
} from './submission-transaction.js';
import {
  SubmissionDispatchRecovery as R,
  knownSubmissionRecoveryCodes,
  classifySubmissionAttempt,
} from './submission-recovery.js';
import {
  SUBMISSION_RECONCILIATION_CONFIG,
  type SubmissionReconciliationConfig,
} from './submission-reconciliation.config.js';
import {
  SUBMISSION_DISPATCH_CONFIG,
  type SubmissionDispatchConfig,
} from './submission-dispatch.config.js';
import {
  SUBMISSION_WORKER_CONFIG,
  type SubmissionWorkerConfig,
} from './submission-worker.config.js';

export interface ReconciliationSummary {
  scanned: number;
  recovered: number;
  redispatchScheduled: number;
  workerRecoveryEligible: number;
  deferred: number;
  blocked: number;
  terminalRepaired: number;
  lostReservations: number;
  infrastructureFailures: number;
}
interface Metadata {
  priorState: string;
  receiptAt: string | null;
  priorCode: string | null;
  workerVersion: string;
  retryDelay: number;
}
interface Reservation {
  id: string;
  submissionId: string;
  token: string;
  version: string;
  workerVersion: string;
  metadata: Metadata;
}
interface Candidate {
  id: string;
  submission_id: string;
  next_attempt_at: string;
  created_at: string;
}
interface Submission {
  id: string;
  status: string;
  judging_schema_version: number;
  output_policy_snapshot: string | null;
  worker_claim_version: string;
  worker_claim_token: string | null;
  lease_expires_at: Date | null;
  processing_deadline_at: Date;
  judge_attempts: number;
  judge_started_at: Date | null;
  judge_job_id: string | null;
  total_test_count: number;
}
interface Outbox {
  id: string;
  job_id: string;
  state: string;
  claim_token: string | null;
  claim_version: string;
  lease_expires_at: Date | null;
  dispatched_at: Date | null;
  receipt_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  dispatch_attempts: number;
}
type Decision = {
  kind:
    | 'redispatchScheduled'
    | 'workerRecoveryEligible'
    | 'deferred'
    | 'blocked'
    | 'terminalRepaired';
  state: string;
  code: string | null;
  message?: string;
  receipt?: string | null;
};

export function parseRecoveryMetadata(message: string | null): Metadata | null {
  try {
    if (!message || message.length > 2048) return null;
    const v = JSON.parse(message);
    if (
      !['PENDING', 'RETRY_WAIT', 'DISPATCHED', 'CLAIMED', 'ABANDONED'].includes(
        v.priorState,
      ) ||
      !(v.receiptAt === null || typeof v.receiptAt === 'string') ||
      !(
        v.priorCode === null ||
        (typeof v.priorCode === 'string' && v.priorCode.length <= 80)
      ) ||
      typeof v.workerVersion !== 'string' ||
      !/^\d+$/.test(v.workerVersion) ||
      !Number.isSafeInteger(v.retryDelay) ||
      v.retryDelay < 0
    )
      return null;
    return v as Metadata;
  } catch {
    return null;
  }
}

@Injectable()
export class SubmissionReconciliationService {
  private active: Promise<ReconciliationSummary> | null = null;
  private cursor: Candidate | null = null;
  private orphanCursor: string | null = null;
  private checkOrphans = true;
  private closing = false;
  constructor(
    private readonly database: DataSource,
    private readonly queue: SubmissionQueueService,
    @Inject(SUBMISSION_RECONCILIATION_CONFIG)
    private readonly config: SubmissionReconciliationConfig,
    @Inject(SUBMISSION_DISPATCH_CONFIG)
    private readonly dispatch: SubmissionDispatchConfig,
    @Inject(SUBMISSION_WORKER_CONFIG)
    private readonly worker: SubmissionWorkerConfig,
    @Optional() private readonly finalization?: SubmissionFinalizationService,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}
  reconcileOnce(): Promise<ReconciliationSummary> {
    assertRuntimePermission(this.runtime, 'SUBMIT_RECOVER', this.database);
    return (this.active ??= this.run().finally(() => {
      this.active = null;
    }));
  }
  async onApplicationShutdown(): Promise<void> {
    this.closing = true;
    if (!this.active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.active,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 15000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  stop() {
    this.closing = true;
  }
  private read<T = Record<string, unknown>[]>(
    sql: string,
    parameters: unknown[] = [],
  ): Promise<T> {
    return submissionTransaction(this.database, (manager) =>
      manager.query<T>(sql, parameters),
    );
  }
  private async run(): Promise<ReconciliationSummary> {
    const summary: ReconciliationSummary = {
      scanned: 0,
      recovered: 0,
      redispatchScheduled: 0,
      workerRecoveryEligible: 0,
      deferred: 0,
      blocked: 0,
      terminalRepaired: 0,
      lostReservations: 0,
      infrastructureFailures: 0,
    };
    try {
      if (this.closing) return summary;
      // Missing outbox rows are themselves durable invariant evidence. Do not fabricate receipts.
      if (this.config.batchSize > 1 || this.checkOrphans) {
        const orphans = await this.read<Array<{ id: string }>>(
          `SELECT s.id FROM submissions s WHERE s.judging_schema_version=1
          AND s.status<>'COMPLETED' AND NOT EXISTS(SELECT 1 FROM submission_dispatch_outbox o WHERE o.submission_id=s.id)
          AND ($1::uuid IS NULL OR s.id>$1::uuid) ORDER BY s.id LIMIT 1`,
          [this.orphanCursor],
        );
        this.orphanCursor = orphans[0]?.id ?? null;
        summary.scanned += orphans.length;
        summary.blocked += orphans.length;
      }
      this.checkOrphans = !this.checkOrphans;
      if (summary.scanned === this.config.batchSize) return summary;
      const c = this.cursor;
      const candidates = await this.read<Candidate[]>(
        `SELECT o.id,o.submission_id,o.next_attempt_at::text,o.created_at::text
        FROM submission_dispatch_outbox o JOIN submissions s ON s.id=o.submission_id
        WHERE s.judging_schema_version=1 AND
          ((o.state='CLAIMED' AND o.lease_expires_at<=clock_timestamp()) OR (o.state<>'CLAIMED' AND o.next_attempt_at<=clock_timestamp()))
          AND (s.status<>'COMPLETED' OR o.state NOT IN ('DISPATCHED','ABANDONED') OR o.last_error_code IS NOT NULL)
          AND ($1::uuid IS NULL OR (o.next_attempt_at,o.created_at,o.id)>($2::timestamptz,$3::timestamptz,$1::uuid))
        ORDER BY o.next_attempt_at,o.created_at,o.id LIMIT $4`,
        [
          c?.id ?? null,
          c?.next_attempt_at ?? null,
          c?.created_at ?? null,
          this.config.batchSize - summary.scanned,
        ],
      );
      if (!candidates.length) {
        this.cursor = null;
        return summary;
      }
      // Waves keep reservations from consuming lease while waiting for a concurrency slot.
      for (
        let offset = 0;
        offset < candidates.length;
        offset += this.config.concurrency
      ) {
        if (this.closing) break;
        const wave = candidates.slice(offset, offset + this.config.concurrency);
        summary.scanned += wave.length;
        const results = await Promise.allSettled(
          wave.map(async (candidate) => {
            const header = await this.read<
              Array<{ last_error_code: string | null }>
            >(
              'SELECT last_error_code FROM submission_dispatch_outbox WHERE id=$1',
              [candidate.id],
            );
            if (
              header[0]?.last_error_code === 'RECOVERY_FINALIZATION_REQUIRED'
            ) {
              if (!this.finalization) return 'deferred' as const;
              const result = await this.finalization.recoverCheckpoint(
                candidate.submission_id,
              );
              return result.kind === 'CONFIRMED' || result.kind === 'EXISTING'
                ? ('terminalRepaired' as const)
                : result.kind === 'OWNERSHIP_LOST'
                  ? ('deferred' as const)
                  : ('blocked' as const);
            }
            const reservation = await this.reserve(candidate);
            if (!reservation) return 'deferred' as const;
            const expired = await this.read<
              Array<{ expired: boolean; status: string }>
            >(
              'SELECT status,processing_deadline_at<=clock_timestamp() AS expired FROM submissions WHERE id=$1',
              [reservation.submissionId],
            );
            if (expired[0]?.expired) {
              if (this.finalization) {
                const result = await this.finalization.finalizeDeadline({
                  submissionId: reservation.submissionId,
                  workerVersion: reservation.workerVersion,
                  outboxToken: reservation.token,
                  outboxVersion: reservation.version,
                });
                return result.kind === 'CONFIRMED' || result.kind === 'EXISTING'
                  ? ('terminalRepaired' as const)
                  : ('blocked' as const);
              }
              if (expired[0].status !== 'RUNNING')
                return this.complete(reservation, { kind: 'UNAVAILABLE' });
              const resolution = await new SubmissionWorkerPersistence(
                this.database,
                this.worker,
              ).resolveExpiredDeadline({
                submissionId: reservation.submissionId,
                workerVersion: reservation.workerVersion,
                outboxToken: reservation.token,
                outboxVersion: reservation.version,
              });
              if (resolution.kind === 'FINALIZATION_REQUIRED')
                return 'deferred' as const;
              // Keep uncertain reservation/evidence intact; a future lease holder reinspects.
              return 'blocked' as const;
            }
            let observation: SubmissionQueueObservation;
            try {
              observation = await this.queue.observe(reservation.submissionId);
            } catch {
              observation = { kind: 'UNAVAILABLE' };
            }
            return this.complete(reservation, observation);
          }),
        );
        this.cursor = wave[wave.length - 1];
        for (const result of results) {
          if (result.status === 'rejected') summary.infrastructureFailures++;
          else {
            summary[result.value]++;
            if (
              ['redispatchScheduled', 'terminalRepaired'].includes(result.value)
            )
              summary.recovered++;
          }
        }
      }
    } catch {
      summary.infrastructureFailures++;
    }
    return summary;
  }
  private async reserve(candidate: Candidate): Promise<Reservation | null> {
    const token = randomUUID();
    let reserved: Reservation | null = null;
    try {
      return await submissionTransaction(this.database, async (manager) => {
        const s = (
          await manager.query<Submission[]>(
            'SELECT * FROM submissions WHERE id=$1 FOR UPDATE SKIP LOCKED',
            [candidate.submission_id],
          )
        )[0];
        if (!s || s.judging_schema_version !== 1) return null;
        // Hold incompatible nonterminal rows without releasing ownership or inventing a verdict.
        if (
          s.status !== 'COMPLETED' &&
          !isSubmissionPolicyEligible(
            s.judging_schema_version,
            s.output_policy_snapshot,
          )
        )
          return null;
        const o = (
          await manager.query<Outbox[]>(
            'SELECT *,dispatched_at::text AS receipt_at FROM submission_dispatch_outbox WHERE id=$1 AND submission_id=$2 FOR UPDATE SKIP LOCKED',
            [candidate.id, s.id],
          )
        )[0];
        if (!o || o.last_error_code === 'RECOVERY_FINALIZATION_REQUIRED')
          return null;
        const now = (
          await manager.query<{ now: Date }[]>(
            'SELECT clock_timestamp() AS now',
          )
        )[0].now;
        if (
          o.state === 'CLAIMED'
            ? o.lease_expires_at === null || o.lease_expires_at > now
            : false
        )
          return null;
        const due = await manager.query(
          "SELECT id FROM submission_dispatch_outbox WHERE id=$1 AND (state='CLAIMED' OR next_attempt_at<=clock_timestamp())",
          [o.id],
        );
        if (!due.length) return null;
        let meta: Metadata;
        if (o.last_error_code === R.REDISPATCH_IN_PROGRESS) {
          const parsed = parseRecoveryMetadata(o.last_error_message);
          if (!parsed) return null;
          meta = parsed;
        } else {
          let delay = this.config.retryMs;
          try {
            const previous = JSON.parse(o.last_error_message ?? 'null');
            if (Number.isSafeInteger(previous?.retryDelay))
              delay = Math.min(
                this.config.maxRetryMs,
                Math.max(this.config.retryMs, previous.retryDelay * 2),
              );
          } catch {
            /* no trusted retry metadata */
          }
          meta = {
            priorState: o.state,
            receiptAt:
              o.receipt_at ??
              this.resumeReceipt(o.last_error_code, o.last_error_message),
            priorCode: o.last_error_code,
            workerVersion: s.worker_claim_version,
            retryDelay: delay,
          };
        }
        const rows = await manager.query<Array<{ claim_version: string }>>(
          `WITH reserved AS (UPDATE submission_dispatch_outbox SET state='CLAIMED',claim_token=$2,claim_version=claim_version+1,
        lease_expires_at=clock_timestamp()+$3*interval '1 millisecond',dispatched_at=NULL,abandoned_at=NULL,
        last_error_code=$4,last_error_message=$5,updated_at=clock_timestamp() WHERE id=$1 RETURNING claim_version) SELECT * FROM reserved`,
          [
            o.id,
            token,
            this.config.leaseMs,
            R.REDISPATCH_IN_PROGRESS,
            JSON.stringify(meta),
          ],
        );
        reserved = {
          id: o.id,
          submissionId: s.id,
          token,
          version: rows[0].claim_version,
          workerVersion: meta.workerVersion,
          metadata: meta,
        };
        return reserved;
      });
    } catch (error) {
      if (!isUncertainSubmissionTransaction(error) || !reserved) throw error;
      const expected = reserved as Reservation;
      const rows = await this.read(
        "SELECT id FROM submission_dispatch_outbox WHERE id=$1 AND state='CLAIMED' AND claim_token=$2 AND claim_version=$3 AND last_error_code=$4 AND lease_expires_at>clock_timestamp()",
        [
          expected.id,
          expected.token,
          expected.version,
          R.REDISPATCH_IN_PROGRESS,
        ],
      );
      if (rows.length) return expected;
      throw error;
    }
  }
  private async complete(
    r: Reservation,
    observation: SubmissionQueueObservation,
  ): Promise<
    | 'redispatchScheduled'
    | 'workerRecoveryEligible'
    | 'deferred'
    | 'blocked'
    | 'terminalRepaired'
    | 'lostReservations'
    | 'infrastructureFailures'
  > {
    let applied: Decision | null = null;
    try {
      return await submissionTransaction(this.database, async (manager) => {
        const s = (
          await manager.query<Submission[]>(
            'SELECT * FROM submissions WHERE id=$1 FOR UPDATE',
            [r.submissionId],
          )
        )[0];
        const o = (
          await manager.query<Outbox[]>(
            'SELECT * FROM submission_dispatch_outbox WHERE id=$1 FOR UPDATE',
            [r.id],
          )
        )[0];
        const now = (
          await manager.query<{ now: Date }[]>(
            'SELECT clock_timestamp() AS now',
          )
        )[0].now;
        if (
          !s ||
          !o ||
          o.state !== 'CLAIMED' ||
          o.claim_token !== r.token ||
          o.claim_version !== r.version ||
          o.last_error_code !== R.REDISPATCH_IN_PROGRESS ||
          !o.lease_expires_at ||
          o.lease_expires_at <= now
        )
          return 'lostReservations';
        // Worker generation cannot change under this reservation without invalidating the observation.
        const tests = await manager.query<
          Array<{ ordinal: number; verdict: string }>
        >(
          'SELECT ordinal,verdict FROM submission_test_results WHERE submission_id=$1 ORDER BY ordinal FOR UPDATE',
          [s.id],
        );
        const attempts = await manager.query<
          Array<{
            state: string;
            ordinal: number;
            provider_submission_reference: string | null;
            intent_authorized_at: Date | null;
            failure_code: string | null;
            result_fingerprint: string | null;
          }>
        >(
          'SELECT state,ordinal,provider_submission_reference,intent_authorized_at,failure_code,result_fingerprint FROM submission_judge_attempts WHERE submission_id=$1 ORDER BY ordinal,attempt_number FOR UPDATE',
          [s.id],
        );
        const decision = this.decide(
          s,
          o,
          tests,
          attempts,
          r,
          observation,
          now,
        );
        applied = decision;
        const delay = Math.min(
          this.config.maxRetryMs,
          r.metadata.retryDelay +
            Math.floor(
              Math.random() * Math.min(251, r.metadata.retryDelay / 4),
            ),
        );
        const meta = JSON.stringify({
          workerVersion: s.worker_claim_version,
          retryDelay: r.metadata.retryDelay,
          reason: decision.message ?? decision.code ?? 'OBSERVED',
        });
        const changed = await manager.query(
          `WITH completed AS (UPDATE submission_dispatch_outbox SET state=$5::varchar,claim_token=NULL,lease_expires_at=NULL,
        dispatched_at=$6::timestamptz,abandoned_at=CASE WHEN $5::varchar='ABANDONED' THEN clock_timestamp() ELSE NULL END,
        last_error_code=$7,last_error_message=$8,next_attempt_at=clock_timestamp()+$9*interval '1 millisecond',updated_at=clock_timestamp()
        WHERE id=$1 AND claim_token=$2 AND claim_version=$3 AND last_error_code=$4 AND lease_expires_at>clock_timestamp() RETURNING id) SELECT id FROM completed`,
          [
            o.id,
            r.token,
            r.version,
            R.REDISPATCH_IN_PROGRESS,
            decision.state,
            decision.receipt ?? null,
            decision.code,
            decision.code ? meta : null,
            decision.kind === 'redispatchScheduled' ||
            (decision.kind === 'workerRecoveryEligible' &&
              decision.message === 'RUNNING_DELIVERY_REQUIRED')
              ? 0
              : delay,
          ],
        );
        return changed.length ? decision.kind : 'lostReservations';
      });
    } catch (error) {
      if (isUncertainSubmissionTransaction(error) && applied) {
        const expected = applied as Decision;
        try {
          const rows = await this.read(
            'SELECT id FROM submission_dispatch_outbox WHERE id=$1 AND claim_version=$2 AND claim_token IS NULL AND lease_expires_at IS NULL AND state=$3 AND last_error_code IS NOT DISTINCT FROM $4',
            [r.id, r.version, expected.state, expected.code],
          );
          if (rows.length) return expected.kind;
        } catch {
          /* Cannot authoritatively confirm the commit. */
        }
      }
      return 'infrastructureFailures';
    }
  }
  private resumeReceipt(
    code: string | null,
    message: string | null,
  ): string | null {
    if (code !== R.WORKER_ELIGIBLE || !message || message.length > 2048)
      return null;
    try {
      const meta = JSON.parse(message);
      return meta.resumeDelivery === true &&
        typeof meta.previousReceiptAt === 'string' &&
        Number.isFinite(new Date(meta.previousReceiptAt).getTime())
        ? meta.previousReceiptAt
        : null;
    } catch {
      return null;
    }
  }
  private decide(
    s: Submission,
    o: Outbox,
    tests: Array<{ ordinal: number; verdict: string }>,
    attempts: Array<{
      state: string;
      ordinal: number;
      provider_submission_reference: string | null;
      intent_authorized_at: Date | null;
      failure_code: string | null;
    }>,
    r: Reservation,
    observation: SubmissionQueueObservation,
    now: Date,
  ): Decision {
    const receipt = r.metadata.receiptAt;
    const state = receipt ? 'DISPATCHED' : 'RETRY_WAIT';
    const block = (code: string, message?: string): Decision => ({
      kind: 'blocked',
      state,
      receipt,
      code,
      message,
    });
    if (
      s.judging_schema_version !== 1 ||
      o.job_id !== s.id ||
      s.worker_claim_version !== r.workerVersion
    )
      return block(R.INVARIANT);
    if (s.status === 'COMPLETED')
      return {
        kind: 'terminalRepaired',
        state: receipt ? 'DISPATCHED' : 'ABANDONED',
        receipt,
        code: null,
      };
    if (r.metadata.priorState === 'ABANDONED')
      return block(R.SUBMISSION_STATE, 'NONTERMINAL_ABANDONED');
    const prior = r.metadata.priorCode;
    if (
      prior &&
      !knownSubmissionRecoveryCodes.includes(prior) &&
      prior !== 'DISPATCH_UNCERTAIN'
    )
      return block(prior, 'UNKNOWN_RECOVERY_CODE');
    if (s.processing_deadline_at <= now) return block(R.DEADLINE);
    if (
      tests.length !== s.total_test_count ||
      tests.some((t, i) => t.ordinal !== i)
    )
      return block(R.INVARIANT);
    if (observation.kind === 'UNAVAILABLE')
      return {
        kind: 'deferred',
        state,
        receipt,
        code: prior ?? R.REDIS_UNCERTAIN,
      };
    if (observation.kind === 'INCOMPATIBLE') return block(R.JOB_CONFLICT);
    if (
      observation.kind === 'MATCH' &&
      ['COMPLETED', 'FAILED'].includes(observation.state)
    )
      return block(R.TERMINAL_JOB);
    if (
      attempts.some(
        (a) =>
          classifySubmissionAttempt(a, tests[a.ordinal]?.verdict) ===
          'INTEGRITY_CONFLICT',
      )
    )
      return block(R.PROVIDER_UNCERTAIN);
    if (
      s.status === 'RUNNING' &&
      s.worker_claim_token &&
      s.lease_expires_at &&
      s.lease_expires_at > now
    ) {
      if (!receipt || s.judge_job_id !== s.id || !s.judge_started_at)
        return block(R.INVARIANT);
      return {
        kind: 'deferred',
        state: 'DISPATCHED',
        receipt,
        code: observation.kind === 'MISSING' ? R.SUBMISSION_STATE : null,
      };
    }
    if (
      attempts.some(
        (a) =>
          a.state === 'TERMINAL_CONFIRMED' &&
          tests[a.ordinal]?.verdict === 'NOT_RUN',
      )
    )
      return block(R.INVARIANT);
    if (s.status === 'RUNNING') {
      if (
        !receipt ||
        !s.worker_claim_token ||
        !s.lease_expires_at ||
        s.lease_expires_at > now ||
        s.judge_job_id !== s.id ||
        !s.judge_started_at
      )
        return block(R.INVARIANT);
      if (s.judge_attempts >= this.worker.maxSessions)
        return block(R.SESSION_LIMIT);
      // Eligibility is durable; only an actual future processing worker consumes it.
      return {
        kind: 'workerRecoveryEligible',
        state: 'DISPATCHED',
        receipt,
        code: R.WORKER_ELIGIBLE,
        message:
          observation.kind === 'MISSING'
            ? 'RUNNING_DELIVERY_REQUIRED'
            : 'EXPIRED_OWNER_ELIGIBLE',
      };
    }
    if (
      s.status !== 'QUEUED' ||
      s.worker_claim_token ||
      s.lease_expires_at ||
      s.worker_claim_version !== '0' ||
      attempts.length ||
      tests.some((t) => t.verdict !== 'NOT_RUN')
    )
      return block(R.INVARIANT);
    if (s.judge_attempts !== 0) return block(R.INVARIANT);
    if (o.dispatch_attempts >= this.dispatch.maxAttempts)
      return block(R.RETRY_EXHAUSTED);
    if (observation.kind === 'MISSING')
      return { kind: 'redispatchScheduled', state: 'RETRY_WAIT', code: null };
    if (observation.kind === 'MATCH' && observation.state !== 'UNKNOWN') {
      if (o.dispatch_attempts === 0)
        return block(R.INVARIANT, 'JOB_WITHOUT_DISPATCH_EVIDENCE');
      // A fresh matching observation supports receipt bookkeeping, never worker health.
      return {
        kind: 'deferred',
        state: 'DISPATCHED',
        receipt: receipt ?? now.toISOString(),
        code: null,
      };
    }
    return { kind: 'deferred', state, receipt, code: R.REDIS_UNCERTAIN };
  }
}
