import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import {
  SUBMISSION_PROCESSING,
  type SubmissionProcessingImplementation,
} from './submission-processing.contract.js';
import {
  SubmissionWorkerPersistence,
  validSubmissionDelivery,
  type WorkerRejection,
} from './submission-worker.persistence.js';
import type { SubmissionJobPayload } from './submission.queue.js';
import { SubmissionFinalizationService } from './submission-finalization.service.js';

export function submissionWorkerOutcomeAction(
  kind: WorkerRejection,
): 'COMPLETE' | 'DEFER' | 'FAIL' {
  if (kind === 'TERMINAL') return 'COMPLETE';
  if (
    [
      'OWNED',
      'OUTBOX_NOT_READY',
      'REPAIR_RESERVED',
      'STALE_OWNER',
      'RECOVERY_NOT_AUTHORIZED',
      'EXPIRED_OWNERSHIP',
      'RETRYABLE_DATABASE_FAILURE',
      'AMBIGUOUS_ACQUISITION',
    ].includes(kind)
  )
    return 'DEFER';
  return 'FAIL';
}
interface Session {
  abort: AbortController;
  timer?: ReturnType<typeof setTimeout>;
  pending?: Promise<boolean>;
  stopped: boolean;
}

@Injectable()
export class SubmissionJobProcessor {
  private sessions = new Set<Session>();
  private jobs = new Set<Promise<void>>();
  private stopping = false;
  private infrastructureVersion = 0;
  constructor(
    private readonly persistence: SubmissionWorkerPersistence,
    @Optional()
    @Inject(SUBMISSION_PROCESSING)
    private readonly implementation?: SubmissionProcessingImplementation,
    @Optional() private readonly finalization?: SubmissionFinalizationService,
    @Optional() private readonly runtimeAuthorization?: ProtectedRuntimeService,
  ) {}
  process(job: Job<SubmissionJobPayload>, lockToken?: string): Promise<void> {
    const operation = this.processDelivery(job, lockToken);
    this.jobs.add(operation);
    void operation
      .finally(() => this.jobs.delete(operation))
      .catch(() => undefined);
    return operation;
  }
  private async processDelivery(
    job: Job<SubmissionJobPayload>,
    lockToken?: string,
  ): Promise<void> {
    assertRuntimePermission(this.runtimeAuthorization, 'SUBMIT_PROCESS');
    const delivery = { id: job.id ?? '', name: job.name, data: job.data };
    if (!validSubmissionDelivery(delivery))
      throw new UnrecoverableError('Invalid submission delivery.');
    if (this.stopping)
      throw new UnrecoverableError('Submission worker is stopping.');
    if (!this.implementation)
      throw new UnrecoverableError('Submission processing is unavailable.');
    const infrastructureVersion = this.infrastructureVersion;
    if (this.runtimeAuthorization)
      await this.runtimeAuthorization.assertSmokeSubmission(delivery.id);
    const acquisition = await this.persistence.claimDelivery(delivery);
    // Shutdown or a Redis disconnect may happen while PostgreSQL is granting the claim.
    // Preserve that durable claim for recovery, without starting new processing.
    if (this.stopping || infrastructureVersion !== this.infrastructureVersion)
      throw new UnrecoverableError(
        'Submission worker authority changed during acquisition.',
      );
    if (acquisition.kind !== 'ACQUIRED') {
      if (acquisition.kind === 'FINALIZATION_REQUIRED' && this.finalization) {
        const result = await this.finalization.recoverCheckpoint(delivery.id);
        if (
          (result.kind === 'CONFIRMED' || result.kind === 'EXISTING') &&
          (await this.persistence.terminalState(delivery.id)) === 'TERMINAL'
        )
          return;
        if (result.kind === 'OWNERSHIP_LOST')
          return this.defer(job, lockToken, 'FINALIZATION_OWNER_STILL_LIVE');
        throw new UnrecoverableError(
          'Submission finalization recovery requires inspection.',
        );
      }
      const action = submissionWorkerOutcomeAction(acquisition.kind);
      if (action === 'COMPLETE') return;
      if (action === 'DEFER')
        return this.defer(job, lockToken, acquisition.kind);
      throw new UnrecoverableError(
        `Submission processing blocked: ${acquisition.kind}`,
      );
    }
    const claim = Object.freeze(acquisition.claim);
    const abort = new AbortController();
    const session: Session = {
      abort,
      stopped: false,
    };
    this.sessions.add(session);
    const refresh = (): Promise<boolean> => {
      if (session.stopped || abort.signal.aborted)
        return Promise.resolve(false);
      if (session.pending) return session.pending;
      session.pending = (async () => {
        try {
          const result = await this.persistence.heartbeat(claim);
          if (result.kind !== 'CONFIRMED') {
            abort.abort('OWNERSHIP_LOST');
            return false;
          }
          return true;
        } catch {
          abort.abort('AUTHORITY_UNCONFIRMED');
          return false;
        }
      })().finally(() => {
        session.pending = undefined;
      });
      return session.pending;
    };
    const schedule = () => {
      if (session.stopped || abort.signal.aborted) return;
      session.timer = setTimeout(() => {
        void refresh().then((alive) => {
          if (alive) schedule();
        });
      }, acquisition.heartbeatAfterMs);
      session.timer.unref();
    };
    try {
      if (!(await refresh()))
        throw new UnrecoverableError(
          'Worker authority could not be confirmed.',
        );
      schedule();
      let mode = acquisition.mode;
      if (mode === 'REINSPECT_REQUIRED') {
        const inspected = await this.persistence.reinspectProcessing(claim);
        if (inspected.kind !== 'CONFIRMED')
          throw new UnrecoverableError(
            'Recovered acquisition could not be reinspected.',
          );
        mode = inspected.mode;
      }
      abort.signal.throwIfAborted();
      const confirmAuthority = async () => {
        if (abort.signal.aborted) return false;
        if (
          this.runtimeAuthorization &&
          !this.runtimeAuthorization.can('SUBMIT_PROCESS')
        ) {
          abort.abort('RUNTIME_AUTHORIZATION_LOST');
          return false;
        }
        const result = await this.persistence.inspectOwnership(claim);
        if (result.kind !== 'CONFIRMED') {
          abort.abort('OWNERSHIP_LOST');
          return false;
        }
        return (
          !abort.signal.aborted &&
          (!this.runtimeAuthorization ||
            this.runtimeAuthorization.can('SUBMIT_PROCESS'))
        );
      };
      const result = await this.implementation.process({
        claim,
        origin: acquisition.origin,
        mode,
        signal: abort.signal,
        confirmAuthority,
        authorizeProviderIntent: async (attemptId) => {
          await this.runtimeAuthorization?.assertSmokeSubmission(
            claim.submissionId,
          );
          if (!(await confirmAuthority())) return { kind: 'STALE_OWNER' };
          const intent = await this.persistence.authorizeProviderIntent(
            claim,
            attemptId,
          );
          return abort.signal.aborted ? { kind: 'STALE_OWNER' } : intent;
        },
      });
      if (result.kind === 'FINALIZATION_REQUIRED' && this.finalization) {
        const finalized = abort.signal.aborted
          ? await this.finalization.recoverCheckpoint(claim.submissionId)
          : await this.finalization.finalizeWorker(claim, result.requirement);
        if (finalized.kind === 'OWNERSHIP_LOST')
          await this.finalization.recoverCheckpoint(claim.submissionId);
      }
      // The implementation cannot make BullMQ success authoritative by returning a value.
      const terminal = await this.persistence.terminalState(claim.submissionId);
      if (terminal === 'TERMINAL') return;
      if (abort.signal.aborted)
        throw new UnrecoverableError(
          'Submission processing stopped without terminal authority.',
        );
      if (result.kind === 'DEFERRED')
        throw new UnrecoverableError(
          'Submission processing deferred; lifecycle recovery is required.',
        );
      throw new UnrecoverableError('Submission remains nonterminal.');
    } catch (error) {
      if (error instanceof UnrecoverableError || error instanceof DelayedError)
        throw error;
      throw new UnrecoverableError(
        'Submission processing did not finish authoritatively.',
      );
    } finally {
      abort.abort('PROCESSING_ENDED');
      session.stopped = true;
      clearTimeout(session.timer);
      await session.pending;
      this.sessions.delete(session);
    }
  }
  private async defer(
    job: Job,
    token: string | undefined,
    reason: string,
  ): Promise<never> {
    if (!token)
      throw new UnrecoverableError(
        `Submission delivery requires recovery: ${reason}`,
      );
    let delay = 5000;
    try {
      const observed = await this.persistence.deliveryDeferral(job.id!);
      if (observed === null)
        throw new UnrecoverableError(
          'Submission delivery deadline is exhausted or ineligible.',
        );
      delay = observed;
    } catch (error) {
      if (error instanceof UnrecoverableError) throw error;
    }
    // attemptsStarted also counts moveToDelayed deliveries. It is not a retry
    // budget: a live PostgreSQL lease can legitimately outlast many deliveries.
    await job.moveToDelayed(Date.now() + delay, token);
    throw new DelayedError();
  }
  signalInfrastructureLoss(): void {
    this.infrastructureVersion++;
    for (const session of this.sessions)
      session.abort.abort('REDIS_AUTHORITY_UNCERTAIN');
  }
  async shutdown(timeoutMs: number): Promise<boolean> {
    this.stopping = true;
    for (const session of this.sessions) {
      session.abort.abort('SHUTDOWN');
      session.stopped = true;
      clearTimeout(session.timer);
    }
    const pending = Promise.allSettled([...this.jobs]);
    // A drain budget, not a fake database timeout: operations use the dedicated bounded pool.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        pending.then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
