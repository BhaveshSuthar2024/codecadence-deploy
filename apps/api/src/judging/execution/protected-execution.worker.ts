import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';
import { DelayedError, UnrecoverableError, type Job } from 'bullmq';

import { RateLimitService } from '../../common/rate-limiting/rate-limit.service.js';
import type { ReservationOwnership } from '../../common/rate-limiting/rate-limit.types.js';
import type { ExecutionLifecycle } from './entities/execution-lifecycle.entity.js';
import { ExecutionTerminalService } from './execution-terminal.service.js';
import {
  ExecutionLifecyclePersistenceService,
  type ProtectedWorkerClaim,
  type ProtectedWorkerIdentity,
} from './execution-lifecycle.persistence.js';
import {
  ExecutionLifecycleState as State,
  ExecutionProviderPhase as Phase,
} from './execution-lifecycle.types.js';
import {
  EXECUTION_PROVIDER,
  type ExecutionProvider,
} from './execution-provider.js';
import {
  assertConfirmedResult,
  isProviderReference,
  type ConfirmedExecutionResult,
} from './execution-result.js';
import type {
  ExecutionJobPayload,
  ExecutionJobResult,
} from './execution.queue.js';

const heartbeatIntervalMs = 5000;
const acceptanceWaitMs = 15000;
const acceptanceDelayMs = 1000;
const maxAcceptanceDeliveries = 16;
type ProtectedPayload = ExecutionJobPayload & {
  protection: NonNullable<ExecutionJobPayload['protection']>;
};
type ProtectedJob = Job<ProtectedPayload, ExecutionJobResult, string>;

class ClaimHeartbeat {
  private readonly abort = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<boolean>;
  private stopped = false;

  constructor(private readonly update: () => Promise<boolean>) {}

  get signal(): AbortSignal {
    return this.abort.signal;
  }

  async refresh(): Promise<boolean> {
    if (this.stopped || this.signal.aborted) return false;
    this.pending ??= (async () => {
      const alive = await Promise.resolve()
        .then(this.update)
        .catch(() => false);
      if (!alive) this.abort.abort();
      return alive;
    })();
    const current = this.pending;
    try {
      return await current;
    } finally {
      if (this.pending === current) this.pending = undefined;
    }
  }

  schedule(): void {
    if (this.stopped || this.signal.aborted) return;
    this.timer = setTimeout(() => {
      void this.refresh().then((alive) => {
        if (alive) this.schedule();
      });
    }, heartbeatIntervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.pending;
  }
}

@Injectable()
export class ProtectedExecutionWorker {
  constructor(
    private readonly persistence: ExecutionLifecyclePersistenceService,
    private readonly rateLimit: RateLimitService,
    @Inject(EXECUTION_PROVIDER) private readonly provider: ExecutionProvider,
    private readonly terminal: ExecutionTerminalService,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
    @Optional() private readonly activation?: ExecutionActivationPolicy,
  ) {}

  async run(
    job: ProtectedJob,
    lockToken?: string,
  ): Promise<ConfirmedExecutionResult> {
    assertRuntimePermission(
      this.runtime,
      'RUN_PROCESS',
      undefined,
      this.activation,
    );
    const { identity, reservation } = job.data.protection;
    if (job.id !== identity.executionId) {
      throw new UnrecoverableError('Protected execution job ID did not match.');
    }
    const input: ProtectedWorkerIdentity = { ...identity, reservation };
    const admission = await this.persistence.readWorkerAdmission(input);
    if (admission.status === 'WAITING') return this.defer(job, lockToken);
    if (admission.status === 'RECOVERY_WAITING') {
      return this.defer(job, lockToken, admission.fencedAt.getTime(), 30_000);
    }
    if (admission.status === 'TERMINAL') {
      if (!admission.finalized) await this.finalizeBestEffort(input);
      return admission.result;
    }
    if (admission.status !== 'ACCEPTED') {
      throw new UnrecoverableError(
        'Protected execution identity or acceptance was fenced.',
      );
    }
    const row = admission.lifecycle;
    await this.runtime?.assertSmokeWork(
      'RUN',
      identity.executionId,
      identity.ownerUserId,
      identity.idempotencyKey,
    );
    if (
      row.state !== State.ENQUEUED ||
      (row.provider_phase !== Phase.NOT_SUBMITTED &&
        row.provider_phase !== Phase.SUBMITTED)
    ) {
      throw new UnrecoverableError(
        'Protected execution requires lifecycle recovery.',
      );
    }
    if (
      row.provider_phase === Phase.SUBMITTED &&
      !isProviderReference(row.provider_submission_reference)
    ) {
      throw new UnrecoverableError(
        'Protected execution has no valid durable submission reference.',
      );
    }
    await this.requireOwnership(input, row);

    const workerClaimToken = randomUUID();
    const result = await this.persistence.claimWorker(
      {
        ...identity,
        expectedWorkerClaimVersion: row.worker_claim_version,
        workerClaimToken,
      },
      reservation,
    );
    if (result !== 'CLAIMED')
      throw new UnrecoverableError('Protected execution claim was fenced.');
    const claim: ProtectedWorkerClaim = {
      ...input,
      workerClaimToken,
      workerClaimVersion: String(BigInt(row.worker_claim_version) + 1n),
    };

    const heartbeat = new ClaimHeartbeat(async () => {
      try {
        assertRuntimePermission(
          this.runtime,
          'RUN_PROCESS',
          undefined,
          this.activation,
        );
      } catch {
        return false;
      }
      return this.persistence.heartbeatProtectedWorker(claim);
    });
    let confirmed: ConfirmedExecutionResult;
    try {
      if (!(await heartbeat.refresh()))
        throw new Error('Worker heartbeat was fenced.');
      heartbeat.schedule();
      const reference =
        row.provider_phase === Phase.SUBMITTED
          ? row.provider_submission_reference!
          : await this.submit(job, claim, heartbeat);
      heartbeat.signal.throwIfAborted();
      const normalized = await this.provider.pollSubmission(
        reference,
        heartbeat.signal,
      );
      if (
        normalized.providerSubmissionReference !== reference ||
        normalized.providerError !== null
      ) {
        throw new Error(
          'Provider result was not confirmed for this submission.',
        );
      }
      confirmed = {
        status: normalized.status,
        stdout: normalized.stdout,
        stderr: normalized.stderr,
        compilationOutput: normalized.compilationOutput,
        executionTimeMs: normalized.executionTimeMs,
        memoryKb: normalized.memoryKb,
      };
      assertConfirmedResult(confirmed);
      heartbeat.signal.throwIfAborted();
      if (
        !(await this.retryFencedWrite(
          () =>
            this.persistence.persistConfirmedResult(
              claim,
              reference,
              confirmed,
            ),
          heartbeat.signal,
        ))
      ) {
        throw new Error('Confirmed result persistence was fenced.');
      }
    } catch {
      // Once claimed, BullMQ retries must not reuse the old claim. PostgreSQL
      // retains the phase and reference for the Stage 2.6 recovery handoff.
      throw new UnrecoverableError(
        'Protected execution requires lifecycle recovery.',
      );
    } finally {
      await heartbeat.stop();
    }
    await this.finalizeBestEffort(input);
    return confirmed;
  }

  private async submit(
    job: ProtectedJob,
    claim: ProtectedWorkerClaim,
    heartbeat: ClaimHeartbeat,
  ): Promise<string> {
    await this.runtime?.assertSmokeWork(
      'RUN',
      claim.executionId,
      claim.ownerUserId,
      claim.idempotencyKey,
    );
    const send = await this.provider.prepareSubmission(job.data.request);
    if (!(await heartbeat.refresh()))
      throw new Error('Worker heartbeat was fenced.');
    await this.requireOwnership(claim, {
      state: State.CLAIMED,
      worker_claim_version: claim.workerClaimVersion,
      worker_claim_token: claim.workerClaimToken,
      provider_phase: Phase.NOT_SUBMITTED,
    });
    heartbeat.signal.throwIfAborted();

    const submissionAttemptId = randomUUID();
    if (
      !(await this.persistence.authorizeProviderSubmission(
        claim,
        submissionAttemptId,
      ))
    ) {
      throw new Error('Provider submission gate was fenced.');
    }
    // Only this invocation obtained the gate. If it loses liveness before
    // sending, leave SUBMITTING intact. Gate commit alone proves no HTTP fact.
    if (!(await heartbeat.refresh()))
      throw new Error('Submission heartbeat was fenced.');
    heartbeat.signal.throwIfAborted();
    try {
      const reference = await send();
      heartbeat.signal.throwIfAborted();
      if (
        !isProviderReference(reference) ||
        !(await this.retryFencedWrite(
          () =>
            this.persistence.persistProviderReference(
              claim,
              submissionAttemptId,
              reference,
            ),
          heartbeat.signal,
        ))
      ) {
        throw new Error('Provider reference persistence was fenced.');
      }
      return reference;
    } catch (error) {
      if (!heartbeat.signal.aborted) {
        await this.persistence
          .markProviderOutcomeUnknown(claim, submissionAttemptId)
          .catch(() => false);
      }
      throw error;
    }
  }

  private async requireOwnership(
    input: ProtectedWorkerIdentity,
    row: Pick<
      ExecutionLifecycle,
      'state' | 'worker_claim_version' | 'worker_claim_token' | 'provider_phase'
    >,
  ): Promise<void> {
    const ownership: ReservationOwnership = await this.rateLimit
      .inspectReservation(input.reservation)
      .catch(() => 'UNAVAILABLE' as const);
    if (ownership === 'OWNED') return;
    await this.persistence
      .recordWorkerOwnershipBlock(
        input,
        {
          state: row.state,
          version: row.worker_claim_version,
          token: row.worker_claim_token,
          phase: row.provider_phase,
        },
        ownership === 'NOT_OWNED'
          ? 'RESERVATION_NOT_OWNED'
          : 'RESERVATION_UNAVAILABLE',
      )
      .catch(() => false);
    if (ownership === 'NOT_OWNED')
      throw new UnrecoverableError(
        'Protected execution reservation is not owned.',
      );
    throw new Error('Protected execution reservation could not be verified.');
  }

  private async retryFencedWrite(
    write: () => Promise<boolean>,
    signal: AbortSignal,
  ): Promise<boolean> {
    signal.throwIfAborted();
    try {
      return await write();
    } catch {
      // A lost commit response can be retried using the identical evidence.
      signal.throwIfAborted();
      return write();
    }
  }

  private async defer(
    job: ProtectedJob,
    lockToken?: string,
    startedAt = job.timestamp,
    waitMs = acceptanceWaitMs,
  ): Promise<never> {
    const now = Date.now();
    const deadline = startedAt + waitMs;
    if (
      !lockToken ||
      !Number.isSafeInteger(startedAt) ||
      startedAt > now ||
      !Number.isSafeInteger(job.attemptsStarted) ||
      job.attemptsStarted >= maxAcceptanceDeliveries ||
      now >= deadline
    ) {
      throw new UnrecoverableError(
        'Protected execution acceptance requires reconciliation.',
      );
    }
    await job.moveToDelayed(
      Math.min(now + acceptanceDelayMs, deadline),
      lockToken,
    );
    throw new DelayedError();
  }

  private async finalizeBestEffort(
    input: ProtectedWorkerIdentity,
  ): Promise<void> {
    // The result is durable. A release failure must not retry provider work.
    await this.terminal.finalize(input).catch(() => undefined);
  }
}
