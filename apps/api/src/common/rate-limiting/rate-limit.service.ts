import { randomUUID } from 'node:crypto';

import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  RateLimitReservationConflictException,
  RateLimitUnavailableException,
} from './rate-limit.exception.js';
import { createRateLimitPolicies } from './rate-limit.policies.js';
import type {
  RateLimitAction,
  RateLimitCategory,
  RateLimitDecision,
  RateLimitPolicy,
  RateLimitReservation,
  ReservationOwnership,
  RollbackOutcome,
  ReleaseOutcome,
  CancelOutcome,
} from './rate-limit.types.js';

type RateLimitOperationalCategory =
  'DUPLICATE_TOKEN' | 'CANCELED' | 'ALREADY_RELEASED' | 'ALREADY_ROLLED_BACK';

export const RATE_LIMIT_REDIS = Symbol('RATE_LIMIT_REDIS');

export interface RateLimitRedisClient {
  eval(script: string, keyCount: number, ...args: unknown[]): Promise<unknown>;
  disconnect(): void;
}

const RESERVE_SCRIPT = `
if redis.call('EXISTS', KEYS[8]) == 1 then
  return {0, 'CANCELED', '1'}
end
if redis.call('EXISTS', KEYS[6]) == 1 then
  return {0, 'ALREADY_RELEASED', '1'}
end
if redis.call('EXISTS', KEYS[7]) == 1 then
  return {0, 'ALREADY_ROLLED_BACK', '1'}
end
if redis.call('EXISTS', KEYS[5]) == 1 then
  return {0, 'DUPLICATE_TOKEN', '1'}
end

local cooldownTtl = redis.call('PTTL', KEYS[1])
if cooldownTtl > 0 then
  return {0, 'COOLDOWN', math.max(1, math.ceil(cooldownTtl / 1000))}
end

local hourly = tonumber(redis.call('GET', KEYS[2]) or '0')
if hourly >= tonumber(ARGV[1]) then
  return {0, 'HOURLY_QUOTA', ARGV[2]}
end

local daily = tonumber(redis.call('GET', KEYS[3]) or '0')
if daily >= tonumber(ARGV[3]) then
  return {0, 'DAILY_QUOTA', ARGV[4]}
end

local concurrent = tonumber(redis.call('GET', KEYS[4]) or '0')
if concurrent >= tonumber(ARGV[5]) then
  return {0, 'CONCURRENT_EXECUTIONS', '1'}
end

redis.call('SET', KEYS[1], ARGV[6], 'PX', ARGV[8])
redis.call('INCR', KEYS[2])
redis.call('PEXPIRE', KEYS[2], ARGV[9], 'NX')
redis.call('INCR', KEYS[3])
redis.call('PEXPIRE', KEYS[3], ARGV[10], 'NX')
redis.call('INCR', KEYS[4])
redis.call('HSET', KEYS[5],
  'token', ARGV[6],
  'action', ARGV[11],
  'userId', ARGV[12],
  'hourWindowId', ARGV[13],
  'dayWindowId', ARGV[14])
return {1}
`;

const MATCH_RESERVATION_IDENTITY = `
local function matches(key)
  return redis.call('HGET', key, 'token') == ARGV[1] and
         redis.call('HGET', key, 'action') == ARGV[2] and
         redis.call('HGET', key, 'userId') == ARGV[3] and
         redis.call('HGET', key, 'hourWindowId') == ARGV[4] and
         redis.call('HGET', key, 'dayWindowId') == ARGV[5]
end
`;

const ROLLBACK_SCRIPT = `
${MATCH_RESERVATION_IDENTITY}
if redis.call('EXISTS', KEYS[6]) == 1 then
  if matches(KEYS[6]) then return 3 end
  return 4
end
if redis.call('EXISTS', KEYS[7]) == 1 then
  if matches(KEYS[7]) then return 2 end
  return 4
end
if redis.call('EXISTS', KEYS[5]) == 0 then
  return 5
end
if redis.call('HGET', KEYS[5], 'token') ~= ARGV[1] or
   redis.call('HGET', KEYS[5], 'action') ~= ARGV[2] or
   redis.call('HGET', KEYS[5], 'userId') ~= ARGV[3] or
   redis.call('HGET', KEYS[5], 'hourWindowId') ~= ARGV[4] or
   redis.call('HGET', KEYS[5], 'dayWindowId') ~= ARGV[5] then
  return 4
end

if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('DEL', KEYS[1])
end

for _, key in ipairs({KEYS[2], KEYS[3], KEYS[4]}) do
  local value = tonumber(redis.call('GET', key) or '0')
  if value > 0 then redis.call('DECR', key) end
end
redis.call('HSET', KEYS[7],
  'token', ARGV[1],
  'action', ARGV[2],
  'userId', ARGV[3],
  'hourWindowId', ARGV[4],
  'dayWindowId', ARGV[5])
redis.call('DEL', KEYS[5])
return 1
`;

const RELEASE_SCRIPT = `
${MATCH_RESERVATION_IDENTITY}
if redis.call('EXISTS', KEYS[7]) == 1 then
  if matches(KEYS[7]) then return 3 end
  return 4
end
if redis.call('EXISTS', KEYS[6]) == 1 then
  if matches(KEYS[6]) then return 2 end
  return 4
end
if redis.call('EXISTS', KEYS[5]) == 0 then
  return 5
end
if not matches(KEYS[5]) then
  return 4
end

local value = tonumber(redis.call('GET', KEYS[4]) or '0')
if value > 0 then redis.call('DECR', KEYS[4]) end
redis.call('HSET', KEYS[6],
  'token', ARGV[1],
  'action', ARGV[2],
  'userId', ARGV[3],
  'hourWindowId', ARGV[4],
  'dayWindowId', ARGV[5])
redis.call('DEL', KEYS[5])
return 1
`;

const INSPECT_SCRIPT = `
if redis.call('EXISTS', KEYS[5]) == 0 then
  return 0
end
if redis.call('HGET', KEYS[5], 'token') ~= ARGV[1] or
   redis.call('HGET', KEYS[5], 'action') ~= ARGV[2] or
   redis.call('HGET', KEYS[5], 'userId') ~= ARGV[3] or
   redis.call('HGET', KEYS[5], 'hourWindowId') ~= ARGV[4] or
   redis.call('HGET', KEYS[5], 'dayWindowId') ~= ARGV[5] then
  return 0
end
return 1
`;

const CANCEL_SCRIPT = `
${MATCH_RESERVATION_IDENTITY}
if redis.call('EXISTS', KEYS[6]) == 1 then
  if matches(KEYS[6]) then return 4 end
  return 6
end
if redis.call('EXISTS', KEYS[7]) == 1 then
  if matches(KEYS[7]) then return 5 end
  return 6
end
if redis.call('EXISTS', KEYS[8]) == 1 then
  if matches(KEYS[8]) then return 2 end
  return 6
end
if redis.call('EXISTS', KEYS[5]) == 1 then
  if redis.call('HGET', KEYS[5], 'token') ~= ARGV[1] or
     redis.call('HGET', KEYS[5], 'action') ~= ARGV[2] or
     redis.call('HGET', KEYS[5], 'userId') ~= ARGV[3] or
     redis.call('HGET', KEYS[5], 'hourWindowId') ~= ARGV[4] or
     redis.call('HGET', KEYS[5], 'dayWindowId') ~= ARGV[5] then
    return 6
  end
  return 3
end
redis.call('HSET', KEYS[8],
  'token', ARGV[1],
  'action', ARGV[2],
  'userId', ARGV[3],
  'hourWindowId', ARGV[4],
  'dayWindowId', ARGV[5])
return 1
`;

@Injectable()
export class RateLimitService implements OnApplicationShutdown {
  private readonly logger = new Logger(RateLimitService.name);
  private readonly policies: ReadonlyMap<RateLimitAction, RateLimitPolicy>;

  constructor(
    @Inject(RATE_LIMIT_REDIS) private readonly redis: RateLimitRedisClient,
    configService: ConfigService,
  ) {
    this.policies = createRateLimitPolicies(configService);
  }

  async reserve(
    action: RateLimitAction,
    userId: string,
    token: string = randomUUID(),
    now = new Date(),
  ): Promise<RateLimitDecision> {
    const policy = this.getPolicy(action);
    const hourWindowId = this.hourWindowId(now);
    const dayWindowId = this.dayWindowId(now);
    const reservation: RateLimitReservation = {
      action,
      userId,
      token,
      hourWindowId,
      dayWindowId,
    };
    const keys = this.keys(reservation);
    const hourTtl = this.nextUtcHour(now) - now.getTime();
    const dayTtl = this.nextUtcDay(now) - now.getTime();

    try {
      const result = await this.redis.eval(
        RESERVE_SCRIPT,
        keys.length,
        ...keys,
        policy.hourlyQuota,
        Math.max(1, Math.ceil(hourTtl / 1000)),
        policy.dailyQuota,
        Math.max(1, Math.ceil(dayTtl / 1000)),
        policy.maxConcurrentExecutions,
        token,
        now.getTime(),
        policy.cooldownSeconds * 1000,
        hourTtl,
        dayTtl,
        action,
        userId,
        hourWindowId,
        dayWindowId,
      );

      const values = this.parseScriptResult(result);
      if (values[0] === 1) {
        return { accepted: true, reservation };
      }

      if (
        values[1] === 'DUPLICATE_TOKEN' ||
        values[1] === 'CANCELED' ||
        values[1] === 'ALREADY_RELEASED' ||
        values[1] === 'ALREADY_ROLLED_BACK'
      ) {
        throw new RateLimitReservationConflictException();
      }

      return {
        accepted: false,
        category: values[1] as RateLimitCategory,
        retryAfterSeconds: values[2],
      };
    } catch (error) {
      if (
        error instanceof RateLimitReservationConflictException ||
        error instanceof RateLimitUnavailableException
      ) {
        throw error;
      }

      this.logger.error('Rate-limit reservation failed.');
      throw new RateLimitUnavailableException();
    }
  }

  async inspectReservation(
    reservation: RateLimitReservation,
  ): Promise<ReservationOwnership> {
    try {
      const result = await this.redis.eval(
        INSPECT_SCRIPT,
        8,
        ...this.keys(reservation),
        reservation.token,
        reservation.action,
        reservation.userId,
        reservation.hourWindowId,
        reservation.dayWindowId,
      );

      if (result === 1) return 'OWNED';
      if (result === 0) return 'NOT_OWNED';
      return 'UNAVAILABLE';
    } catch {
      this.logger.error('Rate-limit reservation inspection failed.');
      return 'UNAVAILABLE';
    }
  }

  async rollback(reservation: RateLimitReservation): Promise<RollbackOutcome> {
    return this.runMutation<RollbackOutcome>(
      ROLLBACK_SCRIPT,
      reservation,
      'rollback',
    );
  }

  async release(reservation: RateLimitReservation): Promise<ReleaseOutcome> {
    return this.runMutation<ReleaseOutcome>(
      RELEASE_SCRIPT,
      reservation,
      'release',
    );
  }

  async cancelReservationAttempt(
    reservation: RateLimitReservation,
  ): Promise<CancelOutcome> {
    try {
      const result = await this.redis.eval(
        CANCEL_SCRIPT,
        8,
        ...this.keys(reservation),
        reservation.token,
        reservation.action,
        reservation.userId,
        reservation.hourWindowId,
        reservation.dayWindowId,
      );

      const outcomes: Record<number, CancelOutcome> = {
        1: 'CANCELED',
        2: 'ALREADY_CANCELED',
        3: 'ALREADY_RESERVED',
        4: 'ALREADY_RELEASED',
        5: 'ALREADY_ROLLED_BACK',
        6: 'NOT_OWNER',
      };
      return typeof result === 'number' && outcomes[result]
        ? outcomes[result]
        : 'UNAVAILABLE';
    } catch {
      this.logger.error('Rate-limit reservation cancellation failed.');
      return 'UNAVAILABLE';
    }
  }

  onApplicationShutdown(): void {
    this.redis.disconnect();
  }

  getPolicy(action: RateLimitAction): RateLimitPolicy {
    const policy = this.policies.get(action);
    if (!policy) {
      throw new Error(`No rate-limit policy is configured for ${action}.`);
    }
    return policy;
  }

  private async runMutation<T extends RollbackOutcome | ReleaseOutcome>(
    script: string,
    reservation: RateLimitReservation,
    operation: 'rollback' | 'release',
  ): Promise<T> {
    try {
      const result = await this.redis.eval(
        script,
        8,
        ...this.keys(reservation),
        reservation.token,
        reservation.action,
        reservation.userId,
        reservation.hourWindowId,
        reservation.dayWindowId,
      );

      const outcomes =
        operation === 'rollback'
          ? ([
              'ROLLED_BACK',
              'ALREADY_ROLLED_BACK',
              'ALREADY_RELEASED',
              'NOT_OWNER',
              'NOT_FOUND',
            ] as const)
          : ([
              'RELEASED',
              'ALREADY_RELEASED',
              'ALREADY_ROLLED_BACK',
              'NOT_OWNER',
              'NOT_FOUND',
            ] as const);

      if (
        typeof result !== 'number' ||
        !Number.isInteger(result) ||
        result < 1 ||
        result > outcomes.length
      ) {
        throw new Error('Rate-limit mutation response was malformed.');
      }

      return outcomes[result - 1] as T;
    } catch {
      this.logger.error('Rate-limit reservation mutation failed.');
      return 'UNAVAILABLE' as T;
    }
  }

  private keys(reservation: RateLimitReservation) {
    this.assertSafeKeyComponent('action', reservation.action);
    this.assertSafeKeyComponent('user ID', reservation.userId);
    this.assertSafeKeyComponent('reservation token', reservation.token);
    this.assertSafeKeyComponent('hour window', reservation.hourWindowId);
    this.assertSafeKeyComponent('day window', reservation.dayWindowId);

    const prefix = `rate-limit:{${reservation.action}:${reservation.userId}}`;
    return [
      `${prefix}:cooldown`,
      `${prefix}:hourly:${reservation.hourWindowId}`,
      `${prefix}:daily:${reservation.dayWindowId}`,
      `${prefix}:concurrent`,
      `${prefix}:reservation:${reservation.token}`,
      `${prefix}:released:${reservation.token}`,
      `${prefix}:rolledback:${reservation.token}`,
      `${prefix}:cancelled:${reservation.token}`,
    ];
  }

  private parseScriptResult(
    result: unknown,
  ): [1] | [0, RateLimitCategory | RateLimitOperationalCategory, number] {
    if (!Array.isArray(result) || (result[0] !== 0 && result[0] !== 1)) {
      throw new Error('Rate-limit Redis response was malformed.');
    }

    if (result[0] === 1) {
      if (result.length !== 1) {
        throw new Error('Rate-limit Redis response was malformed.');
      }
      return [1];
    }

    if (
      result.length !== 3 ||
      typeof result[1] !== 'string' ||
      ![
        'COOLDOWN',
        'HOURLY_QUOTA',
        'DAILY_QUOTA',
        'CONCURRENT_EXECUTIONS',
        'DUPLICATE_TOKEN',
        'CANCELED',
        'ALREADY_RELEASED',
        'ALREADY_ROLLED_BACK',
      ].includes(result[1])
    ) {
      throw new Error('Rate-limit Redis response was malformed.');
    }

    const retryAfterSeconds =
      typeof result[2] === 'number'
        ? result[2]
        : typeof result[2] === 'string' && result[2].trim().length > 0
          ? Number(result[2])
          : Number.NaN;

    if (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) {
      throw new Error('Rate-limit Redis response was malformed.');
    }

    return [
      result[0],
      result[1] as RateLimitCategory | RateLimitOperationalCategory,
      retryAfterSeconds,
    ];
  }

  private assertSafeKeyComponent(name: string, value: string): void {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
      throw new Error(`Invalid rate-limit ${name}.`);
    }
  }

  private hourWindowId(now: Date): string {
    return now.toISOString().slice(0, 13).replaceAll('-', '').replace('T', '');
  }

  private dayWindowId(now: Date): string {
    return now.toISOString().slice(0, 10).replaceAll('-', '');
  }

  private nextUtcHour(now: Date): number {
    const next = new Date(now);
    next.setUTCMinutes(0, 0, 0);
    next.setUTCHours(next.getUTCHours() + 1);
    return next.getTime();
  }

  private nextUtcDay(now: Date): number {
    const next = new Date(now);
    next.setUTCHours(0, 0, 0, 0);
    next.setUTCDate(next.getUTCDate() + 1);
    return next.getTime();
  }
}
