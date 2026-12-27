import type { ExecutionLifecycle } from './entities/execution-lifecycle.entity.js';
import type { ProtectedWorkerIdentity } from './execution-lifecycle.persistence.js';

export type ReconciliationOutcome =
  | 'ACCEPTANCE_RECOVERED'
  | 'PRE_DISPATCH_CLEANED'
  | 'WORKER_RECOVERY_AUTHORIZED'
  | 'REFERENCE_RECOVERY_AUTHORIZED'
  | 'TERMINAL_FINALIZED'
  | 'ALREADY_RECONCILED'
  | 'IDENTITY_FENCED'
  | 'QUEUE_UNAVAILABLE'
  | 'RESERVATION_UNAVAILABLE'
  | 'RESERVATION_INCONSISTENT'
  | 'PROVIDER_OUTCOME_UNKNOWN'
  | 'MISSING_JOB_INSUFFICIENT_EVIDENCE'
  | 'RETENTION_ELIGIBLE'
  | 'MANUAL_INVESTIGATION'
  | 'DELIVERY_PENDING';

export interface ReconciliationLease {
  identity: ProtectedWorkerIdentity;
  token: string;
  version: string;
  dispatch:
    | 'PREPARING'
    | 'RESERVATION_UNKNOWN'
    | 'RATE_REJECTED'
    | 'PRE_ENQUEUE_FAILED'
    | 'DISPATCHING'
    | 'ENQUEUED';
  attempt: 'OPEN' | 'CLOSED';
  cleanup: 'CANCELED' | 'ROLLED_BACK' | null;
  lifecycle: ExecutionLifecycle | null;
  now: Date;
}

export type ReconciliationSchedule =
  | { kind: 'stop' }
  | { kind: 'watch' | 'backoff' }
  | { kind: 'retention'; at: Date };
