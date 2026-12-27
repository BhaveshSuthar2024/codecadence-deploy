import { randomUUID } from 'node:crypto';

import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';
import { ConfigService } from '@nestjs/config';

import { RateLimitService } from '../../common/rate-limiting/rate-limit.service.js';
import { ExecutionLifecyclePersistenceService } from './execution-lifecycle.persistence.js';
import {
  ExecutionLifecycleState as State,
  ExecutionProviderPhase as Phase,
} from './execution-lifecycle.types.js';
import { ExecutionQueueService } from './execution.queue.js';
import { ExecutionTerminalService } from './execution-terminal.service.js';
import type {
  ReconciliationLease,
  ReconciliationOutcome,
  ReconciliationSchedule,
} from './execution-reconciliation.types.js';

const leaseMs = 30_000;
type Decision = {
  outcome: ReconciliationOutcome;
  schedule: ReconciliationSchedule;
};
type QueueEvidence =
  | Awaited<ReturnType<ExecutionQueueService['inspectProtectedDelivery']>>
  | { kind: 'UNAVAILABLE' };

function decision(
  outcome: ReconciliationOutcome,
  kind: 'stop' | 'watch' | 'backoff' = 'backoff',
): Decision {
  return { outcome, schedule: { kind } };
}

@Injectable()
export class ExecutionReconciliationService {
  private readonly logger = new Logger(ExecutionReconciliationService.name);
  private readonly concurrency: number;
  private readonly batchSize: number;
  private readonly staleMs: number;
  private readonly network = new Set<Promise<unknown>>();

  constructor(
    private readonly persistence: ExecutionLifecyclePersistenceService,
    private readonly rateLimit: RateLimitService,
    private readonly queue: ExecutionQueueService,
    private readonly terminal: ExecutionTerminalService,
    config: ConfigService,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
    @Optional() private readonly activation?: ExecutionActivationPolicy,
  ) {
    this.concurrency = config.get<number>(
      'EXECUTION_RECONCILIATION_CONCURRENCY',
      2,
    );
    this.batchSize = config.get<number>(
      'EXECUTION_RECONCILIATION_BATCH_SIZE',
      20,
    );
    this.staleMs = config.get<number>(
      'EXECUTION_RECONCILIATION_STALE_MS',
      30_000,
    );
  }

  async runBatch(signal: AbortSignal): Promise<void> {
    assertRuntimePermission(
      this.runtime,
      'RUN_RECOVER',
      undefined,
      this.activation,
    );
    if (signal.aborted) return;
    const candidates = await this.persistence.listReconciliationCandidates(
      this.batchSize,
    );
    let next = 0;
    const lane = async () => {
      while (!signal.aborted && next < candidates.length) {
        const id = candidates[next++];
        try {
          await this.reconcile(id, signal);
        } catch {
          this.logger.warn(
            'Execution reconciliation could not complete a candidate.',
          );
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(candidates.length, this.concurrency) },
        lane,
      ),
    );
  }

  async reconcile(
    id: string,
    signal: AbortSignal,
  ): Promise<ReconciliationOutcome> {
    assertRuntimePermission(
      this.runtime,
      'RUN_RECOVER',
      undefined,
      this.activation,
    );
    if (signal.aborted) return 'IDENTITY_FENCED';
    const lease = await this.persistence.acquireReconciliation(
      id,
      randomUUID(),
      leaseMs,
    );
    if (!lease) return 'IDENTITY_FENCED';
    let selected: Decision;
    try {
      selected = await this.decide(lease, signal);
    } catch {
      selected = decision('MANUAL_INVESTIGATION');
    }
    const stored = await this.persistence.finishReconciliation(
      lease,
      selected.outcome,
      selected.schedule,
    );
    return stored ? selected.outcome : 'IDENTITY_FENCED';
  }

  private async decide(
    lease: ReconciliationLease,
    signal: AbortSignal,
  ): Promise<Decision> {
    const { lifecycle, dispatch, attempt, cleanup, identity } = lease;
    if (signal.aborted) return decision('IDENTITY_FENCED', 'watch');
    if (dispatch === 'RATE_REJECTED') {
      return attempt === 'CLOSED'
        ? decision('ALREADY_RECONCILED', 'stop')
        : decision('MANUAL_INVESTIGATION');
    }
    if (dispatch === 'PREPARING') {
      if (!(await this.persistence.reconcileCloseBeforeDispatch(lease)))
        return decision('DELIVERY_PENDING', 'watch');
      return this.cleanupBeforeDispatch(lease, signal);
    }
    if (
      dispatch === 'RESERVATION_UNKNOWN' ||
      dispatch === 'PRE_ENQUEUE_FAILED'
    ) {
      if (attempt !== 'CLOSED') return decision('MANUAL_INVESTIGATION');
      if (cleanup) return decision('ALREADY_RECONCILED', 'stop');
      return this.cleanupBeforeDispatch(lease, signal);
    }

    if (
      lifecycle?.state === State.TERMINAL_PENDING &&
      dispatch === 'ENQUEUED'
    ) {
      try {
        const finalization = await this.bounded(
          () => this.terminal.finalize(identity),
          signal,
          10_000,
        );
        if (
          finalization.status === 'FINALIZED' ||
          finalization.status === 'ALREADY_FINALIZED'
        ) {
          return decision('TERMINAL_FINALIZED', 'watch');
        }
        if (finalization.status === 'REDIS_UNAVAILABLE')
          return decision('RESERVATION_UNAVAILABLE');
        if (
          finalization.status === 'RESERVATION_MISSING' ||
          finalization.status === 'RESERVATION_NOT_OWNED' ||
          finalization.status === 'UNEXPECTED_ROLLBACK'
        )
          return decision('RESERVATION_INCONSISTENT');
        return decision(
          finalization.status === 'FENCED'
            ? 'IDENTITY_FENCED'
            : 'MANUAL_INVESTIGATION',
        );
      } catch {
        return decision('MANUAL_INVESTIGATION');
      }
    }
    if (lifecycle?.state === State.RELEASED && dispatch === 'ENQUEUED') {
      const at = lifecycle.retention_expires_at;
      if (!at) return decision('MANUAL_INVESTIGATION');
      return at <= lease.now
        ? decision('RETENTION_ELIGIBLE', 'stop')
        : {
            outcome: 'ALREADY_RECONCILED',
            schedule: { kind: 'retention', at },
          };
    }

    if (attempt !== 'OPEN' || !lifecycle) return decision('IDENTITY_FENCED');
    if (
      lifecycle.provider_phase === Phase.SUBMITTING ||
      lifecycle.provider_phase === Phase.OUTCOME_UNKNOWN
    ) {
      return decision('PROVIDER_OUTCOME_UNKNOWN');
    }
    if (
      lifecycle.state === State.CLAIMED &&
      Math.max(
        lifecycle.worker_heartbeat_at?.getTime() ?? 0,
        lifecycle.updated_at.getTime(),
      ) >
        lease.now.getTime() - this.staleMs
    )
      return decision('DELIVERY_PENDING', 'watch');
    const observed = await this.inspectQueue(identity, signal);
    if (observed.kind !== 'MATCH') return this.queueProblem(observed.kind);

    if (dispatch === 'DISPATCHING') {
      return (await this.persistence.reconcileAcceptance(lease))
        ? decision('ACCEPTANCE_RECOVERED', 'watch')
        : decision('IDENTITY_FENCED');
    }
    if (dispatch !== 'ENQUEUED') return decision('IDENTITY_FENCED');
    if (observed.state === 'active')
      return decision('DELIVERY_PENDING', 'watch');
    if (observed.state !== 'waiting' && observed.state !== 'delayed')
      return decision('MANUAL_INVESTIGATION');
    if (lifecycle.state === State.ENQUEUED)
      return decision('DELIVERY_PENDING', 'watch');

    if (lifecycle.state === State.CLAIMED) {
      if (
        !(await this.persistence.reconcileWorkerClaim(
          lease,
          'fence',
          this.staleMs,
        ))
      )
        return decision('IDENTITY_FENCED');
      // Inspect the original job again. There is no Redis mutation that could
      // outlive this lease or create another delivery.
      const latest = await this.inspectQueue(identity, signal);
      if (latest.kind !== 'MATCH') return this.queueProblem(latest.kind);
      if (latest.state !== 'waiting' && latest.state !== 'delayed') {
        return decision(
          latest.state === 'active'
            ? 'DELIVERY_PENDING'
            : 'MANUAL_INVESTIGATION',
        );
      }
    } else if (lifecycle.state !== State.RECLAIMING) {
      return decision('MANUAL_INVESTIGATION');
    }
    return (await this.persistence.reconcileWorkerClaim(
      lease,
      'authorize',
      this.staleMs,
    ))
      ? decision(
          lifecycle.provider_phase === Phase.SUBMITTED
            ? 'REFERENCE_RECOVERY_AUTHORIZED'
            : 'WORKER_RECOVERY_AUTHORIZED',
          'watch',
        )
      : decision('IDENTITY_FENCED');
  }

  private async cleanupBeforeDispatch(
    lease: ReconciliationLease,
    signal: AbortSignal,
  ): Promise<Decision> {
    const reservation = lease.identity.reservation;
    let outcome: 'CANCELED' | 'ROLLED_BACK';
    try {
      const cancellation = await this.bounded(
        () => this.rateLimit.cancelReservationAttempt(reservation),
        signal,
      );
      switch (cancellation) {
        case 'CANCELED':
        case 'ALREADY_CANCELED':
          outcome = 'CANCELED';
          break;
        case 'ALREADY_ROLLED_BACK':
          outcome = 'ROLLED_BACK';
          break;
        case 'ALREADY_RESERVED': {
          const ownership = await this.bounded(
            () => this.rateLimit.inspectReservation(reservation),
            signal,
          );
          if (ownership === 'UNAVAILABLE')
            return decision('RESERVATION_UNAVAILABLE');
          if (ownership !== 'OWNED')
            return decision('RESERVATION_INCONSISTENT');
          const rollback = await this.bounded(
            () => this.rateLimit.rollback(reservation),
            signal,
          );
          if (rollback === 'UNAVAILABLE')
            return decision('RESERVATION_UNAVAILABLE');
          if (rollback !== 'ROLLED_BACK' && rollback !== 'ALREADY_ROLLED_BACK')
            return decision('RESERVATION_INCONSISTENT');
          outcome = 'ROLLED_BACK';
          break;
        }
        case 'UNAVAILABLE':
          return decision('RESERVATION_UNAVAILABLE');
        default:
          return decision('RESERVATION_INCONSISTENT');
      }
    } catch {
      return decision('RESERVATION_UNAVAILABLE');
    }
    return (await this.persistence.reconcileRecordCleanup(lease, outcome))
      ? decision('PRE_DISPATCH_CLEANED', 'stop')
      : decision('IDENTITY_FENCED');
  }

  private async inspectQueue(
    identity: ReconciliationLease['identity'],
    signal: AbortSignal,
  ): Promise<QueueEvidence> {
    try {
      return await this.bounded(
        () => this.queue.inspectProtectedDelivery(identity),
        signal,
      );
    } catch {
      return { kind: 'UNAVAILABLE' };
    }
  }

  private queueProblem(kind: 'MISMATCH' | 'MISSING' | 'UNAVAILABLE'): Decision {
    if (kind === 'MISMATCH') return decision('IDENTITY_FENCED');
    return decision(
      kind === 'MISSING'
        ? 'MISSING_JOB_INSUFFICIENT_EVIDENCE'
        : 'QUEUE_UNAVAILABLE',
    );
  }

  private async bounded<T>(
    call: () => Promise<T>,
    signal: AbortSignal,
    timeout = 3000,
  ): Promise<T> {
    signal.throwIfAborted();
    if (this.network.size >= this.concurrency)
      throw new Error('Reconciliation network budget is full.');
    const pending = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return call();
    });
    this.network.add(pending);
    const settled = () => {
      this.network.delete(pending);
    };
    void pending.then(settled, settled);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Reconciliation deadline elapsed.')),
            timeout,
          );
        }),
      ]);
      signal.throwIfAborted();
      return result;
    } finally {
      clearTimeout(timer);
    }
  }
}
