import { randomUUID } from 'node:crypto';

import {
  Inject,
  Injectable,
  OnApplicationShutdown,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { redisTlsOptions } from '../../config/redis-transport.js';

import {
  RUN_CODE_RATE_LIMIT_ACTION,
  type RateLimitReservation,
} from '../../common/rate-limiting/rate-limit.types.js';
import type {
  ProtectedEnqueueIdentity,
  ProtectedWorkerIdentity,
} from './execution-lifecycle.persistence.js';
import {
  assertExecutionRequest,
  ExecutionValidationError,
  type ExecutionRequest,
} from './execution-request.js';
import type {
  ConfirmedExecutionResult,
  ExecutionResult,
} from './execution-result.js';

export const EXECUTION_QUEUE_NAME = 'code-executions';
export const EXECUTION_QUEUE = Symbol('EXECUTION_QUEUE');
export const PROTECTED_EXECUTION_JOB = 'execute-protected-v1';

export interface ExecutionJobPayload {
  executionId: string;
  ownerUserId: string;
  request: ExecutionRequest;
  providerSubmissionReference?: string;
  protection?: {
    version: 1;
    identity: ProtectedEnqueueIdentity;
    reservation: RateLimitReservation;
  };
}

const uuid = (value: unknown) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
const positiveBigint = (value: unknown) =>
  typeof value === 'string' &&
  /^[1-9][0-9]{0,18}$/.test(value) &&
  BigInt(value) <= 9_223_372_036_854_775_807n;

export function isProtectedExecutionJob(
  payload: ExecutionJobPayload,
): payload is ExecutionJobPayload & {
  protection: NonNullable<ExecutionJobPayload['protection']>;
} {
  return Object.hasOwn(payload, 'protection');
}

function assertProtection(payload: ExecutionJobPayload): void {
  const protection = payload.protection;
  const identity = protection?.identity;
  const reservation = protection?.reservation;
  if (
    protection?.version !== 1 ||
    !identity ||
    !reservation ||
    !uuid(identity.executionId) ||
    !uuid(identity.ownerUserId) ||
    identity.executionId !== payload.executionId ||
    identity.ownerUserId !== payload.ownerUserId ||
    !uuid(identity.enqueueAttemptId) ||
    !uuid(identity.enqueueOwnerToken) ||
    !uuid(identity.reservationToken) ||
    !positiveBigint(identity.lifecycleGeneration) ||
    identity.rateLimitAction !== RUN_CODE_RATE_LIMIT_ACTION ||
    reservation.action !== identity.rateLimitAction ||
    reservation.userId !== identity.ownerUserId ||
    reservation.token !== identity.reservationToken ||
    typeof reservation.dayWindowId !== 'string' ||
    !/^[0-9]{8}$/.test(reservation.dayWindowId) ||
    typeof reservation.hourWindowId !== 'string' ||
    !/^[0-9]{8}(?:[01][0-9]|2[0-3])$/.test(reservation.hourWindowId) ||
    !reservation.hourWindowId.startsWith(reservation.dayWindowId)
  )
    throw new ExecutionValidationError(
      'Protected execution job identity is invalid.',
    );

  const unkeyed =
    identity.idempotencyKeyId === null &&
    identity.idempotencyKey === null &&
    identity.idempotencyGeneration === null &&
    identity.idempotencyGenerationId === null;
  if (
    !unkeyed &&
    (!uuid(identity.idempotencyKeyId) ||
      !uuid(identity.idempotencyGenerationId) ||
      typeof identity.idempotencyKey !== 'string' ||
      !/^[A-Za-z0-9._~-]{1,128}$/.test(identity.idempotencyKey) ||
      !positiveBigint(identity.idempotencyGeneration))
  ) {
    throw new ExecutionValidationError(
      'Protected execution job generation identity is invalid.',
    );
  }
}

export function assertExecutionJobPayload(
  value: unknown,
): asserts value is ExecutionJobPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ExecutionValidationError(
      'Execution job payload must be an object.',
    );
  }

  const payload = value as Record<string, unknown>;

  if (
    typeof payload.executionId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(payload.executionId)
  ) {
    throw new ExecutionValidationError('Execution job has an invalid ID.');
  }

  if (
    typeof payload.ownerUserId !== 'string' ||
    payload.ownerUserId.length === 0 ||
    payload.ownerUserId.length > 128
  ) {
    throw new ExecutionValidationError(
      'Execution job has an invalid owner ID.',
    );
  }

  assertExecutionRequest(payload.request);
  if (Object.hasOwn(payload, 'protection')) {
    assertProtection(payload as unknown as ExecutionJobPayload);
  }

  if (
    payload.providerSubmissionReference !== undefined &&
    (typeof payload.providerSubmissionReference !== 'string' ||
      payload.providerSubmissionReference.length > 512)
  ) {
    throw new ExecutionValidationError(
      'Execution job has an invalid provider reference.',
    );
  }
}

export type ExecutionQueueState = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
export type ExecutionJobResult = ExecutionResult | ConfirmedExecutionResult;

export interface ExecutionQueueSnapshot {
  executionId: string;
  state: ExecutionQueueState;
  result?: ExecutionJobResult;
  failureMessage?: string;
}

export function createExecutionQueue(
  connection: ReturnType<typeof createExecutionRedisConnection>,
  skipMetasUpdate = false,
): Queue<ExecutionJobPayload, ExecutionJobResult, string> {
  return new Queue<ExecutionJobPayload, ExecutionJobResult, string>(
    EXECUTION_QUEUE_NAME,
    { connection, ...(skipMetasUpdate ? { skipMetasUpdate: true } : {}) },
  );
}

export function createExecutionRedisConnection(configService: ConfigService) {
  const password = configService.get<string>('EXECUTION_REDIS_PASSWORD', '');

  return {
    host: configService.getOrThrow<string>('EXECUTION_REDIS_HOST'),
    port: configService.getOrThrow<number>('EXECUTION_REDIS_PORT'),
    ...redisTlsOptions(configService),
    ...(configService.get<string>('EXECUTION_REDIS_USERNAME')
      ? { username: configService.get<string>('EXECUTION_REDIS_USERNAME') }
      : {}),
    ...(password ? { password } : {}),
    maxRetriesPerRequest: null,
    disableClientInfo: true,
  };
}

@Injectable()
export class ExecutionQueueService implements OnApplicationShutdown {
  private readonly maxAttempts: number;
  private readonly backoffMs: number;
  private readonly defaultLimits: Pick<
    ExecutionRequest,
    'cpuTimeLimitSeconds' | 'wallTimeLimitSeconds' | 'memoryLimitKb'
  >;

  constructor(
    @Inject(EXECUTION_QUEUE)
    private readonly queue: Queue<
      ExecutionJobPayload,
      ExecutionJobResult,
      string
    > | null,
    private readonly configService: ConfigService,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
    @Optional() private readonly activation?: ExecutionActivationPolicy,
  ) {
    this.maxAttempts = configService.getOrThrow<number>(
      'EXECUTION_MAX_ATTEMPTS',
    );
    this.backoffMs = configService.getOrThrow<number>('EXECUTION_BACKOFF_MS');
    this.defaultLimits = {
      cpuTimeLimitSeconds: configService.getOrThrow<number>(
        'EXECUTION_DEFAULT_CPU_TIME_SECONDS',
      ),
      wallTimeLimitSeconds: configService.getOrThrow<number>(
        'EXECUTION_DEFAULT_WALL_TIME_SECONDS',
      ),
      memoryLimitKb: configService.getOrThrow<number>(
        'EXECUTION_DEFAULT_MEMORY_KB',
      ),
    };
  }

  createRequest(
    input: Pick<ExecutionRequest, 'languageId' | 'sourceCode' | 'stdin'>,
  ): ExecutionRequest {
    return { ...input, ...this.defaultLimits };
  }

  async enqueue(
    request: ExecutionRequest,
    ownerUserId: string,
    executionId: string = randomUUID(),
  ): Promise<{ executionId: string }> {
    if (
      this.runtime ||
      process.env.NODE_ENV !== 'test' ||
      this.configService.get('NODE_ENV') !== 'test'
    )
      throw new Error(
        'Legacy Run Code enqueue is forbidden in application runtimes.',
      );
    assertExecutionRequest(request);

    if (
      typeof ownerUserId !== 'string' ||
      ownerUserId.length === 0 ||
      ownerUserId.length > 128
    ) {
      throw new Error('ownerUserId must be a non-empty string.');
    }

    if (!/^[A-Za-z0-9_-]{1,128}$/.test(executionId)) {
      throw new Error(
        'executionId must contain only letters, numbers, "_" or "-".',
      );
    }

    return this.add({ executionId, ownerUserId, request });
  }

  // Preparation is synchronous and never calls BullMQ. Once the returned
  // function is invoked, every error is treated as an ambiguous add outcome.
  prepareProtectedEnqueue(
    request: ExecutionRequest,
    identity: ProtectedEnqueueIdentity,
    reservation: RateLimitReservation,
  ): () => Promise<{ executionId: string }> {
    assertRuntimePermission(
      this.runtime,
      'RUN_ADMIT',
      undefined,
      this.activation,
    );
    const payload: ExecutionJobPayload = {
      executionId: identity.executionId,
      ownerUserId: identity.ownerUserId,
      request: { ...request },
      protection: {
        version: 1,
        identity: { ...identity },
        reservation: { ...reservation },
      },
    };
    assertExecutionJobPayload(payload);
    if (
      identity.ownerUserId !== reservation.userId ||
      identity.reservationToken !== reservation.token ||
      identity.rateLimitAction !== reservation.action
    ) {
      throw new ExecutionValidationError(
        'Execution reservation identity did not match.',
      );
    }
    return () => {
      assertRuntimePermission(
        this.runtime,
        'RUN_ADMIT',
        undefined,
        this.activation,
      );
      return this.add(payload);
    };
  }

  private async add(
    payload: ExecutionJobPayload,
  ): Promise<{ executionId: string }> {
    if (!this.queue)
      throw new ServiceUnavailableException('Execution is offline.');
    await this.queue.add(
      payload.protection ? PROTECTED_EXECUTION_JOB : 'execute',
      payload,
      {
        jobId: payload.executionId,
        attempts: this.maxAttempts,
        backoff: { type: 'exponential', delay: this.backoffMs },
        removeOnComplete: { age: 3600, count: 100 },
        removeOnFail: { age: 86400, count: 100 },
      },
    );

    return { executionId: payload.executionId };
  }

  async getForUser(
    executionId: string,
    ownerUserId: string,
  ): Promise<ExecutionQueueSnapshot | null> {
    if (!this.queue) return null;
    const job = await this.queue.getJob(executionId);

    if (
      !job ||
      job.data.ownerUserId !== ownerUserId ||
      job.name === PROTECTED_EXECUTION_JOB ||
      isProtectedExecutionJob(job.data)
    ) {
      return null;
    }

    const state = await job.getState();

    return {
      executionId,
      state: this.mapState(state),
      ...(state === 'completed' ? { result: job.returnvalue } : {}),
      ...(state === 'failed' ? { failureMessage: job.failedReason } : {}),
    };
  }

  async inspectProtectedDelivery(
    input: ProtectedWorkerIdentity,
  ): Promise<
    { kind: 'MISSING' | 'MISMATCH' } | { kind: 'MATCH'; state: string }
  > {
    if (!this.queue)
      throw new ServiceUnavailableException('Execution recovery is offline.');
    const job = await this.queue.getJob(input.executionId);
    if (!job) return { kind: 'MISSING' };
    try {
      assertExecutionJobPayload(job.data);
    } catch {
      return { kind: 'MISMATCH' };
    }
    if (
      job.name !== PROTECTED_EXECUTION_JOB ||
      job.id !== input.executionId ||
      !isProtectedExecutionJob(job.data)
    )
      return { kind: 'MISMATCH' };
    const { identity, reservation } = job.data.protection;
    const identityKeys = [
      'executionId',
      'ownerUserId',
      'enqueueAttemptId',
      'enqueueOwnerToken',
      'rateLimitAction',
      'reservationToken',
      'lifecycleGeneration',
      'idempotencyKeyId',
      'idempotencyKey',
      'idempotencyGeneration',
      'idempotencyGenerationId',
    ] as const;
    const reservationKeys = [
      'action',
      'userId',
      'token',
      'hourWindowId',
      'dayWindowId',
    ] as const;
    if (
      !identityKeys.every((key) => identity[key] === input[key]) ||
      !reservationKeys.every(
        (key) => reservation[key] === input.reservation[key],
      )
    ) {
      return { kind: 'MISMATCH' };
    }
    const state = await job.getState();
    return state === 'unknown' ? { kind: 'MISSING' } : { kind: 'MATCH', state };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue?.close();
  }

  private mapState(state: string): ExecutionQueueState {
    if (state === 'completed') {
      return 'COMPLETED';
    }

    if (state === 'failed') {
      return 'FAILED';
    }

    if (state === 'active') {
      return 'RUNNING';
    }

    return 'QUEUED';
  }
}
