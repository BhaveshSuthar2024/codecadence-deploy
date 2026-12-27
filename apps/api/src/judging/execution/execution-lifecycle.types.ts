export enum ExecutionEnqueueAttemptState {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

export enum ExecutionIdempotencyGenerationState {
  RESERVING = 'RESERVING',
  REJECTED = 'REJECTED',
  ACTIVE = 'ACTIVE',
  TERMINAL = 'TERMINAL',
  ABANDONED = 'ABANDONED',
}

export enum ExecutionLifecycleState {
  PENDING_ENQUEUE = 'PENDING_ENQUEUE',
  ENQUEUED = 'ENQUEUED',
  CLAIMED = 'CLAIMED',
  TERMINAL_PENDING = 'TERMINAL_PENDING',
  RECLAIMING = 'RECLAIMING',
  RELEASED = 'RELEASED',
}

export enum ExecutionProviderPhase {
  NOT_SUBMITTED = 'NOT_SUBMITTED',
  SUBMITTING = 'SUBMITTING',
  SUBMITTED = 'SUBMITTED',
  OUTCOME_UNKNOWN = 'OUTCOME_UNKNOWN',
  TERMINAL_CONFIRMED = 'TERMINAL_CONFIRMED',
}

export interface KeyedExecutionIdentity {
  idempotencyKeyId: string;
  idempotencyKey: string;
  idempotencyGeneration: string;
}

export interface ExecutionAttemptIdentity {
  enqueueAttemptId: string;
  ownerUserId: string;
  rateLimitAction: string;
  reservationToken: string;
  enqueueOwnerToken: string;
  idempotencyKeyId: string | null;
  idempotencyKey: string | null;
  idempotencyGeneration: string | null;
}

export type KeyedAttemptOutcome = 'CREATED' | 'REUSED' | 'CONFLICT' | 'NOT_ELIGIBLE';
export type LifecycleTransitionOutcome = 'TRANSITIONED' | 'ILLEGAL_TRANSITION' | 'STALE';
export type AttemptCloseOutcome = 'CLOSED' | 'ALREADY_CLOSED' | 'IDENTITY_MISMATCH' | 'NOT_FOUND';
export type ReservationClaimOutcome = 'CLAIMED' | 'NOT_FOUND' | 'IDENTITY_MISMATCH' | 'STALE' | 'TOKEN_REUSED';
