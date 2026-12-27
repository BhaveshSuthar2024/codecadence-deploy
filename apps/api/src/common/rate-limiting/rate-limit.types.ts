export const RUN_CODE_RATE_LIMIT_ACTION = 'RUN_CODE' as const;

export type RateLimitAction = typeof RUN_CODE_RATE_LIMIT_ACTION | (string & {});

export type RateLimitCategory =
  | 'COOLDOWN'
  | 'HOURLY_QUOTA'
  | 'DAILY_QUOTA'
  | 'CONCURRENT_EXECUTIONS';

export interface RateLimitPolicy {
  cooldownSeconds: number;
  hourlyQuota: number;
  dailyQuota: number;
  maxConcurrentExecutions: number;
}

export interface RateLimitReservation {
  action: RateLimitAction;
  userId: string;
  token: string;
  hourWindowId: string;
  dayWindowId: string;
}

export type ReservationOwnership = 'OWNED' | 'NOT_OWNED' | 'UNAVAILABLE';

export type RollbackOutcome =
  | 'ROLLED_BACK'
  | 'ALREADY_ROLLED_BACK'
  | 'ALREADY_RELEASED'
  | 'NOT_OWNER'
  | 'NOT_FOUND'
  | 'UNAVAILABLE';

export type ReleaseOutcome =
  | 'RELEASED'
  | 'ALREADY_RELEASED'
  | 'ALREADY_ROLLED_BACK'
  | 'NOT_OWNER'
  | 'NOT_FOUND'
  | 'UNAVAILABLE';

export type CancelOutcome =
  | 'CANCELED'
  | 'ALREADY_CANCELED'
  | 'ALREADY_RESERVED'
  | 'ALREADY_RELEASED'
  | 'ALREADY_ROLLED_BACK'
  | 'NOT_OWNER'
  | 'NOT_FOUND'
  | 'UNAVAILABLE';

export interface RateLimitAccepted {
  accepted: true;
  reservation: RateLimitReservation;
}

export interface RateLimitRejected {
  accepted: false;
  category: RateLimitCategory;
  retryAfterSeconds: number;
}

export type RateLimitDecision = RateLimitAccepted | RateLimitRejected;
