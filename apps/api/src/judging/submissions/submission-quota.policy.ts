import type { RateLimitPolicy } from '../../common/rate-limiting/rate-limit.types.js';

/** Fixed V1 policy: the database's count constraint is also capped at ten. */
export const SUBMISSION_QUOTA_POLICY = Object.freeze({
  cooldownSeconds: 5,
  dailyQuota: 10,
  // Fixed UTC hours are contained within UTC days; no hourly counter is needed.
  hourlyQuota: 10,
  maxConcurrentExecutions: 1,
} satisfies Readonly<RateLimitPolicy>);
