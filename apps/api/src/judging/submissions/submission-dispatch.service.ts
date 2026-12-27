import { isSubmissionPolicyEligible } from './submission-output-policy.js';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { SubmissionQueueService } from './submission.queue.js';
import { SubmissionDispatchRecovery } from './submission-recovery.js';
import { resumeDeliveryEvidence } from './submission-resume-delivery.js';
import {
  SUBMISSION_WORKER_CONFIG,
  createSubmissionWorkerConfig,
  type SubmissionWorkerConfig,
} from './submission-worker.config.js';
export { SubmissionDispatchRecovery } from './submission-recovery.js';
import {
  submissionTransaction,
  isUncertainSubmissionTransaction,
} from './submission-transaction.js';
import {
  SUBMISSION_DISPATCH_CONFIG,
  type SubmissionDispatchConfig,
} from './submission-dispatch.config.js';

interface Claim {
  id: string;
  submission_id: string;
  claim_token: string;
  claim_version: string;
  dispatch_attempts: number;
  resume?: boolean;
  workerToken?: string;
  workerVersion?: string;
  resumeMessage?: string;
}

@Injectable()
export class SubmissionDispatchService {
  private closing = false;
  stop() {
    this.closing = true;
  }
  private claimCursor: {
    next_attempt_at: string;
    created_at: string;
    id: string;
  } | null = null;
  private activeDispatch: Promise<{
    claimed: number;
    dispatched: number;
    deferred: number;
    lost: number;
  }> | null = null;
  constructor(
    private readonly database: DataSource,
    private readonly queue: SubmissionQueueService,
    @Inject(SUBMISSION_DISPATCH_CONFIG)
    private readonly config: SubmissionDispatchConfig,
    @Optional()
    @Inject(SUBMISSION_WORKER_CONFIG)
    private readonly workerConfig: SubmissionWorkerConfig = createSubmissionWorkerConfig(
      { get: (_key, fallback) => fallback },
    ),
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  dispatchOnce() {
    assertRuntimePermission(this.runtime, 'SUBMIT_DISPATCH', this.database);
    if (!this.activeDispatch) {
      this.activeDispatch = this.runBatch().finally(() => {
        this.activeDispatch = null;
      });
    }
    return this.activeDispatch;
  }

  private async runBatch(): Promise<{
    claimed: number;
    dispatched: number;
    deferred: number;
    lost: number;
  }> {
    const summary = { claimed: 0, dispatched: 0, deferred: 0, lost: 0 };
    // Claim only one concurrency-sized wave at a time: waiting batches never consume leases.
    while (!this.closing && summary.claimed < this.config.batchSize) {
      const claims = await this.claim(
        Math.min(
          this.config.concurrency,
          this.config.batchSize - summary.claimed,
        ),
      );
      if (!claims.length) break;
      summary.claimed += claims.length;
      const results = await Promise.allSettled(
        claims.map((claim) => this.deliver(claim)),
      );
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
        else summary[result.value] += 1;
      }
    }
    return summary;
  }

  private claim(limit: number): Promise<Claim[]> {
    return this.claimOrdered(limit);
  }

  private async claimOrdered(limit: number): Promise<Claim[]> {
    // Outbox-only cleanup commits before any submission lock is acquired.
    await submissionTransaction(this.database, async (manager) => {
      await manager.query(
        `WITH exhausted AS (
        SELECT id FROM submission_dispatch_outbox WHERE state='CLAIMED'
          AND lease_expires_at <= clock_timestamp() AND dispatch_attempts >= $1
          AND last_error_code IS DISTINCT FROM 'RECOVERY_REDISPATCH_IN_PROGRESS'
          AND (last_error_code IS NULL OR last_error_code='DISPATCH_UNCERTAIN')
        ORDER BY lease_expires_at, id LIMIT $2 FOR UPDATE SKIP LOCKED
      ) UPDATE submission_dispatch_outbox o SET state='RETRY_WAIT', claim_token=NULL,
        lease_expires_at=NULL, last_error_code=$3, last_error_message=NULL,
        next_attempt_at=clock_timestamp(), updated_at=clock_timestamp()
        FROM exhausted e WHERE o.id=e.id`,
        [
          this.config.maxAttempts,
          limit,
          SubmissionDispatchRecovery.RETRY_EXHAUSTED,
        ],
      );
    });
    const token = randomUUID();
    let captured: Claim[] = [];
    try {
      return await submissionTransaction(this.database, async (manager) => {
        const claims: Claim[] = [];
        const cursor = this.claimCursor;
        const candidates = await manager.query<
          Array<{
            id: string;
            submission_id: string;
            next_attempt_at: string;
            created_at: string;
          }>
        >(
          `SELECT o.id,o.submission_id,o.next_attempt_at::text AS next_attempt_at,o.created_at::text AS created_at
          FROM submission_dispatch_outbox o JOIN submissions s ON s.id=o.submission_id
          WHERE s.judging_schema_version=1 AND ((s.status='QUEUED' AND s.worker_claim_token IS NULL AND s.lease_expires_at IS NULL AND (o.last_error_code IS NULL OR o.last_error_code='DISPATCH_UNCERTAIN'))
            OR(s.status='RUNNING' AND s.worker_claim_token IS NOT NULL AND s.lease_expires_at<=clock_timestamp() AND o.last_error_code='RECOVERY_WORKER_ELIGIBLE'))
          AND s.processing_deadline_at>clock_timestamp() AND o.job_id=s.id AND o.dispatch_attempts<$1
          AND (((o.state IN ('PENDING','RETRY_WAIT') OR(o.state='DISPATCHED' AND s.status='RUNNING')) AND o.next_attempt_at<=clock_timestamp()) OR (o.state='CLAIMED' AND o.lease_expires_at<=clock_timestamp()))
          AND ($2::uuid IS NULL OR (o.next_attempt_at,o.created_at,o.id)>($3::timestamptz,$4::timestamptz,$2::uuid))
          ORDER BY o.next_attempt_at,o.created_at,o.id LIMIT 100`,
          [
            this.config.maxAttempts,
            cursor?.id ?? null,
            cursor?.next_attempt_at ?? null,
            cursor?.created_at ?? null,
          ],
        );
        if (!candidates.length) this.claimCursor = null;
        for (const candidate of candidates) {
          this.claimCursor = candidate;
          const submissions = await manager.query(
            `SELECT * FROM submissions WHERE id=$1 AND judging_schema_version=1 AND ((status='QUEUED'
            AND worker_claim_token IS NULL AND lease_expires_at IS NULL) OR(status='RUNNING' AND worker_claim_token IS NOT NULL AND lease_expires_at<=clock_timestamp())) AND processing_deadline_at>clock_timestamp() FOR UPDATE SKIP LOCKED`,
            [candidate.submission_id],
          );
          if (!submissions.length) continue;
          if (
            !isSubmissionPolicyEligible(
              submissions[0].judging_schema_version,
              submissions[0].output_policy_snapshot,
            )
          )
            continue;
          const outboxes = await manager.query(
            'SELECT *,dispatched_at::text AS receipt_at FROM submission_dispatch_outbox WHERE id=$1 FOR UPDATE SKIP LOCKED',
            [candidate.id],
          );
          if (!outboxes.length) continue;
          const resume = submissions[0].status === 'RUNNING';
          const evidence = resume
            ? await resumeDeliveryEvidence(
                manager,
                submissions[0],
                outboxes[0],
                this.workerConfig.maxSessions,
              )
            : null;
          if (resume && !evidence) continue;
          const rows = await manager.query<Claim[]>(
            `WITH claimed AS (UPDATE submission_dispatch_outbox SET state='CLAIMED',claim_token=$2,
            claim_version=claim_version+1,lease_expires_at=clock_timestamp()+$3*interval '1 millisecond',dispatch_attempts=dispatch_attempts+1,
            dispatched_at=NULL,abandoned_at=NULL,last_error_message=CASE WHEN $5 THEN $6 ELSE last_error_message END,updated_at=clock_timestamp() WHERE id=$1 AND job_id=submission_id AND dispatch_attempts<$4
            AND ($5 OR (last_error_code IS NULL OR last_error_code='DISPATCH_UNCERTAIN'))
            AND ((state IN ('PENDING','RETRY_WAIT') AND next_attempt_at<=clock_timestamp()) OR($5 AND state='DISPATCHED' AND next_attempt_at<=clock_timestamp()) OR (state='CLAIMED' AND lease_expires_at<=clock_timestamp())) RETURNING *) SELECT * FROM claimed`,
            [
              candidate.id,
              token,
              this.config.leaseMs,
              this.config.maxAttempts,
              resume,
              evidence?.message ?? null,
            ],
          );
          claims.push(
            ...rows.map((row) => ({
              ...row,
              resume,
              workerToken: evidence?.workerToken,
              workerVersion: evidence?.workerVersion,
              resumeMessage: evidence?.message,
            })),
          );
          if (claims.length === limit) break;
        }
        captured = claims;
        if (claims.length) this.claimCursor = null;
        return claims;
      });
    } catch (error) {
      if (!isUncertainSubmissionTransaction(error)) throw error;
      // Resolve only our exact token and identities; never create another claim on unknown commit.
      if (!captured.length) throw error;
      const resolved = await this.database.query<Claim[]>(
        `SELECT * FROM submission_dispatch_outbox WHERE id=ANY($1::uuid[]) AND claim_token=$2 AND state='CLAIMED' AND lease_expires_at>clock_timestamp()`,
        [captured.map((c) => c.id), token],
      );
      return resolved.map((row) => ({
        ...row,
        ...captured.find((c) => c.id === row.id),
        claim_version: row.claim_version,
      }));
    }
  }

  private async deliver(
    claim: Claim,
  ): Promise<'dispatched' | 'deferred' | 'lost'> {
    let code: string | null = null;
    const ownership = await this.database.query(
      `SELECT id FROM submission_dispatch_outbox
      WHERE id=$1 AND submission_id=$2 AND state='CLAIMED' AND claim_token=$3
        AND claim_version=$4 AND lease_expires_at > clock_timestamp()`,
      [claim.id, claim.submission_id, claim.claim_token, claim.claim_version],
    );
    if (!ownership.length) return 'lost';
    try {
      const eligible = claim.resume
        ? await submissionTransaction(this.database, async (manager) => {
            const s = (
              await manager.query(
                'SELECT * FROM submissions WHERE id=$1 FOR UPDATE',
                [claim.submission_id],
              )
            )[0];
            const o = (
              await manager.query(
                'SELECT *,dispatched_at::text AS receipt_at FROM submission_dispatch_outbox WHERE id=$1 FOR UPDATE',
                [claim.id],
              )
            )[0];
            if (
              !s ||
              !o ||
              o.state !== 'CLAIMED' ||
              o.claim_token !== claim.claim_token ||
              o.claim_version !== claim.claim_version ||
              s.worker_claim_token !== claim.workerToken ||
              s.worker_claim_version !== claim.workerVersion
            )
              return [];
            const now = (
              await manager.query('SELECT clock_timestamp() AS now')
            )[0].now;
            if (!o.lease_expires_at || o.lease_expires_at <= now) return [];
            return (await resumeDeliveryEvidence(
              manager,
              s,
              o,
              this.workerConfig.maxSessions,
            ))
              ? [s]
              : [];
          })
        : await this.database.query(
            `SELECT id FROM submissions WHERE id = $1
        AND judging_schema_version = 1 AND status = 'QUEUED' AND worker_claim_token IS NULL
        AND processing_deadline_at > clock_timestamp()`,
            [claim.submission_id],
          );
      if (!eligible.length) code = SubmissionDispatchRecovery.SUBMISSION_STATE;
      else {
        if (claim.resume) {
          const observed = await this.queue.observe(claim.submission_id);
          if (observed.kind === 'UNAVAILABLE')
            throw new Error('Resume delivery observation uncertain');
          if (observed.kind === 'INCOMPATIBLE')
            throw {
              getResponse: () => ({ code: 'SUBMISSION_QUEUE_JOB_CONFLICT' }),
            };
          if (
            observed.kind === 'MATCH' &&
            ['COMPLETED', 'FAILED'].includes(observed.state)
          )
            code = SubmissionDispatchRecovery.TERMINAL_JOB;
        }
        if (!code) {
          await this.queue.enqueue(claim.submission_id);
          const snapshot = await this.queue.inspect(claim.submission_id);
          if (!snapshot || snapshot.state === 'UNKNOWN')
            code = 'DISPATCH_UNCERTAIN';
          else if (
            snapshot.state === 'COMPLETED' ||
            snapshot.state === 'FAILED'
          )
            code = SubmissionDispatchRecovery.TERMINAL_JOB;
        }
      }
    } catch (error) {
      const response = (
        error as { getResponse?: () => unknown }
      )?.getResponse?.();
      code =
        (response as { code?: string })?.code ===
        'SUBMISSION_QUEUE_JOB_CONFLICT'
          ? SubmissionDispatchRecovery.JOB_CONFLICT
          : 'DISPATCH_UNCERTAIN';
    }
    if (claim.dispatch_attempts >= this.config.maxAttempts && code)
      code = SubmissionDispatchRecovery.RETRY_EXHAUSTED;
    // DB failure leaves CLAIMED intact; lease expiry provides recovery. Never delete Redis jobs.
    const outcome = await submissionTransaction(
      this.database,
      async (manager) => {
        const submissions = await manager.query(
          `SELECT *, processing_deadline_at > clock_timestamp() AS in_time
        FROM submissions WHERE id = $1 FOR UPDATE`,
          [claim.submission_id],
        );
        let resumeValid = false;
        if (claim.resume) {
          const o = (
            await manager.query(
              'SELECT *,dispatched_at::text AS receipt_at FROM submission_dispatch_outbox WHERE id=$1 FOR UPDATE',
              [claim.id],
            )
          )[0];
          if (
            submissions[0]?.worker_claim_token === claim.workerToken &&
            submissions[0]?.worker_claim_version === claim.workerVersion &&
            o?.claim_token === claim.claim_token &&
            o?.claim_version === claim.claim_version
          )
            resumeValid = !!(await resumeDeliveryEvidence(
              manager,
              submissions[0],
              o,
              this.workerConfig.maxSessions,
            ));
        }
        if (
          (claim.resume ? !resumeValid : submissions[0]?.status !== 'QUEUED') ||
          !submissions[0]?.in_time
        )
          code = SubmissionDispatchRecovery.SUBMISSION_STATE;
        const delay = this.retryDelay(claim.dispatch_attempts);
        const rows = await manager.query(
          `WITH acknowledged AS (UPDATE submission_dispatch_outbox SET
        state = $5::varchar, claim_token = NULL, lease_expires_at = NULL,
        dispatched_at = CASE WHEN $5::varchar = 'DISPATCHED' THEN clock_timestamp() ELSE NULL END,
        next_attempt_at = clock_timestamp() + $6 * interval '1 millisecond',
        last_error_code = $7, last_error_message = $8, updated_at = clock_timestamp()
        WHERE last_error_code IS DISTINCT FROM 'RECOVERY_FINALIZATION_REQUIRED' AND id = $1 AND submission_id = $2 AND state = 'CLAIMED'
          AND claim_token = $3 AND claim_version = $4 AND lease_expires_at > clock_timestamp()
        RETURNING id) SELECT id FROM acknowledged`,
          [
            claim.id,
            claim.submission_id,
            claim.claim_token,
            claim.claim_version,
            code ? 'RETRY_WAIT' : 'DISPATCHED',
            delay,
            claim.resume && (!code || code === 'DISPATCH_UNCERTAIN')
              ? SubmissionDispatchRecovery.WORKER_ELIGIBLE
              : code,
            claim.resume ? (claim.resumeMessage ?? null) : null,
          ],
        );
        return !rows.length ? 'lost' : code ? 'deferred' : 'dispatched';
      },
    );
    if (outcome !== 'lost') return outcome;
    // A separate authoritative read distinguishes worker receipt from lost dispatch ownership.
    const receipts = await this.database.query(
      `SELECT s.id FROM submissions s JOIN submission_dispatch_outbox o ON o.submission_id=s.id
      WHERE s.id=$1 AND s.judging_schema_version=1 AND s.status IN ('RUNNING','COMPLETED')
      AND s.judge_job_id=s.id::text AND s.judge_started_at IS NOT NULL AND s.judge_attempts>0 AND s.worker_claim_version>0
      AND o.id=$2 AND o.job_id=s.id AND o.state='DISPATCHED' AND o.dispatched_at IS NOT NULL
      AND o.claim_token IS NULL AND o.lease_expires_at IS NULL AND o.abandoned_at IS NULL
      AND o.claim_version=$3 AND o.last_error_code IS NULL
      AND ($4::bigint IS NULL OR s.worker_claim_version>$4::bigint)`,
      [
        claim.submission_id,
        claim.id,
        claim.claim_version,
        claim.resume ? claim.workerVersion : null,
      ],
    );
    // HANDOFF_ALREADY_ACCEPTED counts as dispatched, not as evidence of worker health.
    const receiptOutcome = receipts.length
      ? 'HANDOFF_ALREADY_ACCEPTED'
      : 'LOST';
    return receiptOutcome === 'HANDOFF_ALREADY_ACCEPTED'
      ? 'dispatched'
      : 'lost';
  }

  private retryDelay(attempt: number): number {
    const base = Math.min(
      this.config.maxRetryMs,
      this.config.retryMs * 2 ** Math.min(attempt - 1, 20),
    );
    return Math.min(
      this.config.maxRetryMs,
      base + Math.floor(Math.random() * Math.min(251, base / 4)),
    );
  }
}
