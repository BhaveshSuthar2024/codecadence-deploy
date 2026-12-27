import type { ConfigService } from '@nestjs/config';

import {
  RUN_CODE_RATE_LIMIT_ACTION,
  type RateLimitAction,
  type RateLimitPolicy,
} from './rate-limit.types.js';

export function createRateLimitPolicies(
  configService: Pick<ConfigService, 'getOrThrow'>,
): ReadonlyMap<RateLimitAction, RateLimitPolicy> {
  return new Map<RateLimitAction, RateLimitPolicy>([
    [RUN_CODE_RATE_LIMIT_ACTION, {
      cooldownSeconds: configService.getOrThrow<number>(
        'EXECUTION_RATE_LIMIT_COOLDOWN_SECONDS',
      ),
      hourlyQuota: configService.getOrThrow<number>(
        'EXECUTION_RATE_LIMIT_HOURLY_QUOTA',
      ),
      dailyQuota: configService.getOrThrow<number>(
        'EXECUTION_RATE_LIMIT_DAILY_QUOTA',
      ),
      maxConcurrentExecutions: configService.getOrThrow<number>(
        'EXECUTION_RATE_LIMIT_CONCURRENT_EXECUTIONS',
      ),
    }],
  ]);
}
