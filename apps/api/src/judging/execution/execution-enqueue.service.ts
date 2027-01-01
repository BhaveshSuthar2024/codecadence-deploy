import { createHash, randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';

import {
  RateLimitExceededException,
  RateLimitUnavailableException,
} from '../../common/rate-limiting/rate-limit.exception.js';
import { RateLimitService } from '../../common/rate-limiting/rate-limit.service.js';
import {
  RUN_CODE_RATE_LIMIT_ACTION,
  type RateLimitCategory,
  type RateLimitReservation,
} from '../../common/rate-limiting/rate-limit.types.js';
import {
  ExecutionLifecyclePersistenceService,
  type CreateKeyedAttemptInput,
  type KeyedAttemptResult,
  type ProtectedEnqueueIdentity,
} from './execution-lifecycle.persistence.js';
import { ExecutionEnqueueAttemptState } from './execution-lifecycle.types.js';
import {
  assertExecutionRequest,
  ExecutionValidationError,
  type ExecutionRequest,
} from './execution-request.js';
import { ExecutionQueueService } from './execution.queue.js';
import type { ExecutionStartResponse } from './execution.service.js';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';

const categories: ReadonlySet<RateLimitCategory> = new Set([
  'COOLDOWN',
  'HOURLY_QUOTA',
  'DAILY_QUOTA',
  'CONCURRENT_EXECUTIONS',
]);

class ExecutionIdempotencyException extends ConflictException {}

function reservationFor(
  ownerUserId: string,
  token: string,
  startedAt: Date,
): RateLimitReservation {
  // Match the fixed UTC window identities used by RateLimitService.reserve.
  const utc = startedAt.toISOString();
  return {
    action: RUN_CODE_RATE_LIMIT_ACTION,
    userId: ownerUserId,
    token,
    hourWindowId: utc.slice(0, 13).replaceAll('-', '').replace('T', ''),
    dayWindowId: utc.slice(0, 10).replaceAll('-', ''),
  };
}

function requestFingerprint(request: ExecutionRequest): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        request.languageId,
        request.sourceCode,
        request.stdin,
        request.cpuTimeLimitSeconds,
        request.wallTimeLimitSeconds,
        request.memoryLimitKb,
      ]),
    )
    .digest('hex');
}

@Injectable()
export class ExecutionEnqueueService {
  private readonly logger = new Logger(ExecutionEnqueueService.name);

  constructor(
    private readonly persistence: ExecutionLifecyclePersistenceService,
    private readonly rateLimit: RateLimitService,
    private readonly queue: ExecutionQueueService,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
    @Optional() private readonly activation?: ExecutionActivationPolicy,
  ) {}

  async start(
    request: ExecutionRequest,
    ownerUserId: string,
    idempotencyKey?: string,
  ): Promise<ExecutionStartResponse> {
    try {
      assertExecutionRequest(request);
    } catch (error) {
      if (error instanceof ExecutionValidationError)
        throw new BadRequestException(error.message);
      throw error;
    }
    if (
      idempotencyKey !== undefined &&
      (typeof idempotencyKey !== 'string' ||
        !/^[A-Za-z0-9._~-]{1,128}$/.test(idempotencyKey))
    ) {
      throw new BadRequestException(
        'Idempotency-Key must contain 1 to 128 URL-safe characters.',
      );
    }

    if (
      this.runtime ||
      (process.env.NODE_ENV !== 'test' && !this.activation?.isIntegration)
    ) {
      const existing = idempotencyKey
        ? await this.persistence.readCommittedReplay(
            ownerUserId,
            idempotencyKey,
          )
        : null;
      if (
        existing &&
        existing.request_fingerprint !== requestFingerprint(request)
      )
        throw new ExecutionIdempotencyException({
          statusCode: 409,
          code: 'EXECUTION_IDEMPOTENCY_CONFLICT',
          message:
            'This idempotency key was used with a different execution request.',
        });
      if (existing?.state === 'ENQUEUED')
        return this.queued(existing.execution_id);
      assertRuntimePermission(this.runtime, 'RUN_ADMIT');
    }
    if (this.runtime?.requiresAdmissionFence) {
      try {
        return await this.runtime.withAdmission(
          'RUN',
          () => this.startNew(request, ownerUserId, idempotencyKey),
          { userId: ownerUserId, idempotencyKey },
        );
      } catch (error) {
        // A competing admission may have committed since the first read. This
        // lookup never spends another smoke slot or creates a new generation.
        if (idempotencyKey) {
          const replay = await this.persistence.readCommittedReplay(
            ownerUserId,
            idempotencyKey,
          );
          if (
            replay &&
            replay.request_fingerprint !== requestFingerprint(request)
          )
            throw new ExecutionIdempotencyException({
              statusCode: 409,
              code: 'EXECUTION_IDEMPOTENCY_CONFLICT',
              message:
                'This idempotency key was used with a different execution request.',
            });
          if (
            replay?.state === 'ENQUEUED' &&
            replay.request_fingerprint === requestFingerprint(request)
          )
            return this.queued(replay.execution_id);
        }
        throw error;
      }
    }
    return this.startNew(request, ownerUserId, idempotencyKey);
  }
  private async startNew(
    request: ExecutionRequest,
    ownerUserId: string,
    idempotencyKey?: string,
  ): Promise<ExecutionStartResponse> {
    try {
      const attempt = {
        enqueueAttemptId: randomUUID(),
        ownerUserId,
        rateLimitAction: RUN_CODE_RATE_LIMIT_ACTION,
        reservationToken: randomUUID(),
        enqueueOwnerToken: randomUUID(),
        dispatch: {
          executionId: randomUUID(),
          reservationStartedAt: new Date(),
        },
      };
      await this.runtime?.bindSmokeWork('RUN', attempt.dispatch.executionId);
      const keyed =
        idempotencyKey === undefined
          ? null
          : await this.acquireKeyedAttempt({
              ...attempt,
              idempotencyKey,
              requestFingerprint: requestFingerprint(request),
            });
      if (keyed?.outcome === 'REPLAY') return this.queued(keyed.executionId);

      const row =
        keyed?.attempt ??
        (await this.persistence.createUnkeyedAttempt({
          ...attempt,
          idempotencyKeyId: null,
          idempotencyKey: null,
          idempotencyGeneration: null,
        }));
      const identity: ProtectedEnqueueIdentity = {
        executionId: attempt.dispatch.executionId,
        enqueueAttemptId: row.enqueue_attempt_id,
        ownerUserId: row.owner_user_id,
        rateLimitAction: row.rate_limit_action,
        reservationToken: row.reservation_token,
        enqueueOwnerToken: row.enqueue_owner_token,
        idempotencyKeyId: row.idempotency_key_id,
        idempotencyKey: row.idempotency_key,
        idempotencyGeneration: row.idempotency_generation,
        idempotencyGenerationId: keyed?.generationId ?? null,
        lifecycleGeneration: '1',
      };
      const { reservationStartedAt } = attempt.dispatch;
      const expected = reservationFor(
        ownerUserId,
        identity.reservationToken,
        reservationStartedAt,
      );
      const decision = await this.reserve(
        identity,
        expected,
        reservationStartedAt,
      );
      if (!decision.accepted) {
        const retry = Math.ceil(decision.retryAfterSeconds);
        await this.persistence.closeProtectedEnqueue(identity, {
          state: 'RATE_REJECTED',
          category: decision.category,
          retryAfterAt: new Date(Date.now() + retry * 1000),
        });
        throw new RateLimitExceededException(decision.category, retry);
      }

      let add: ReturnType<ExecutionQueueService['prepareProtectedEnqueue']>;
      try {
        await this.persistence.createLifecycle(identity);
        add = this.queue.prepareProtectedEnqueue(
          request,
          identity,
          decision.reservation,
        );
        await this.persistence.beginProtectedDispatch(identity);
      } catch {
        await this.closeAndFinalize(identity, expected, 'PRE_ENQUEUE_FAILED');
        throw new RateLimitUnavailableException();
      }

      // DISPATCHING is durable before the add can be issued. A lost response or
      // a failed SQL commit after the add is left intact for reconciliation.
      await add();
      await this.persistence.finishProtectedDispatch(identity);
      return this.queued(identity.executionId);
    } catch (error) {
      if (
        error instanceof RateLimitExceededException ||
        error instanceof ExecutionIdempotencyException ||
        error instanceof RateLimitUnavailableException
      ) {
        throw error;
      }
      this.logger.error('Protected execution enqueue did not complete.');
      throw new RateLimitUnavailableException();
    }
  }

  private async acquireKeyedAttempt(
    input: CreateKeyedAttemptInput,
  ): Promise<
    | Extract<KeyedAttemptResult, { outcome: 'CREATED' }>
    | { outcome: 'REPLAY'; executionId: string }
  > {
    let result = await this.persistence.createKeyedAttempt(input);
    if (result.outcome === 'NOT_ELIGIBLE') {
      const previous = await this.persistence.getKeyedDispatch(
        input.ownerUserId,
        input.idempotencyKey,
        result.generationId,
      );
      if (
        !previous ||
        previous.state !== 'RATE_REJECTED' ||
        previous.attempt_state !== ExecutionEnqueueAttemptState.CLOSED ||
        !previous.rejection_retry_after_at ||
        !previous.rejection_category
      ) {
        throw new RateLimitUnavailableException();
      }
      const remaining = Math.ceil(
        (previous.rejection_retry_after_at.getTime() - Date.now()) / 1000,
      );
      if (remaining > 0)
        throw new RateLimitExceededException(
          previous.rejection_category,
          remaining,
        );

      const reservation = reservationFor(
        input.ownerUserId,
        previous.reservation_token,
        previous.reservation_started_at,
      );
      const cancellation =
        await this.rateLimit.cancelReservationAttempt(reservation);
      // An unexpected live reservation on a policy rejection is left for
      // reconciliation. Missing, released, and unavailable are not proof.
      if (
        cancellation !== 'CANCELED' &&
        cancellation !== 'ALREADY_CANCELED' &&
        cancellation !== 'ALREADY_ROLLED_BACK'
      ) {
        throw new RateLimitUnavailableException();
      }
      // Take a fresh timestamp after any network calls for the new reservation.
      if (!input.dispatch) throw new Error('Dispatch identity was missing.');
      input.dispatch.reservationStartedAt = new Date();
      result = await this.persistence.createKeyedAttempt(input, {
        finalizationConclusive: true,
        keyId: previous.idempotency_key_id,
        generationId: result.generationId,
        generation: previous.idempotency_generation,
        enqueueAttemptId: previous.enqueue_attempt_id,
      });
    }

    if (result.outcome === 'CREATED') return result;
    if (result.outcome === 'CONFLICT') {
      throw new ExecutionIdempotencyException({
        statusCode: 409,
        code: 'EXECUTION_IDEMPOTENCY_CONFLICT',
        message:
          'This idempotency key was used with a different execution request.',
      });
    }
    if (result.outcome === 'REUSED') {
      const existing = await this.persistence.getKeyedDispatch(
        input.ownerUserId,
        input.idempotencyKey,
        result.generationId,
      );
      if (existing?.state === 'ENQUEUED')
        return { outcome: 'REPLAY', executionId: existing.execution_id };
      if (
        existing?.state === 'PREPARING' ||
        existing?.state === 'DISPATCHING'
      ) {
        throw new ExecutionIdempotencyException({
          statusCode: 409,
          code: 'EXECUTION_IN_PROGRESS',
          message: 'This execution request is still being processed.',
        });
      }
    }
    throw new RateLimitUnavailableException();
  }

  private async reserve(
    identity: ProtectedEnqueueIdentity,
    expected: RateLimitReservation,
    startedAt: Date,
  ) {
    try {
      if (
        reservationFor(expected.userId, expected.token, new Date())
          .hourWindowId !== expected.hourWindowId
      ) {
        throw new Error('Reservation window changed before dispatch.');
      }
      const result = await this.rateLimit.reserve(
        expected.action,
        expected.userId,
        expected.token,
        startedAt,
      );
      if (
        result.accepted === true &&
        result.reservation &&
        result.reservation.action === expected.action &&
        result.reservation.userId === expected.userId &&
        result.reservation.token === expected.token &&
        result.reservation.hourWindowId === expected.hourWindowId &&
        result.reservation.dayWindowId === expected.dayWindowId
      ) {
        return result;
      }
      if (
        result.accepted === false &&
        categories.has(result.category) &&
        typeof result.retryAfterSeconds === 'number' &&
        Number.isSafeInteger(Math.ceil(result.retryAfterSeconds)) &&
        result.retryAfterSeconds > 0 &&
        result.retryAfterSeconds <= 86_400
      ) {
        return result;
      }
      throw new Error('Unrecognized reservation response.');
    } catch {
      await this.closeAndFinalize(identity, expected, 'RESERVATION_UNKNOWN');
      throw new RateLimitUnavailableException();
    }
  }

  private async closeAndFinalize(
    identity: ProtectedEnqueueIdentity,
    reservation: RateLimitReservation,
    state: 'RESERVATION_UNKNOWN' | 'PRE_ENQUEUE_FAILED',
  ): Promise<void> {
    try {
      await this.persistence.closeProtectedEnqueue(identity, { state });
      let cleanup: 'CANCELED' | 'ROLLED_BACK' | undefined;
      if (state === 'RESERVATION_UNKNOWN') {
        const cancellation =
          await this.rateLimit.cancelReservationAttempt(reservation);
        if (cancellation === 'CANCELED' || cancellation === 'ALREADY_CANCELED')
          cleanup = 'CANCELED';
        if (cancellation === 'ALREADY_ROLLED_BACK') cleanup = 'ROLLED_BACK';
        if (cancellation !== 'ALREADY_RESERVED' && !cleanup) return;
      }
      if (
        !cleanup &&
        (await this.rateLimit.inspectReservation(reservation)) === 'OWNED'
      ) {
        const rollback = await this.rateLimit.rollback(reservation);
        if (rollback === 'ROLLED_BACK' || rollback === 'ALREADY_ROLLED_BACK')
          cleanup = 'ROLLED_BACK';
      }
      if (cleanup)
        await this.persistence.recordProtectedCleanup(identity, state, cleanup);
    } catch {
      this.logger.error('Protected execution finalization did not complete.');
    }
  }

  private queued(executionId: string): ExecutionStartResponse {
    return { executionId, state: 'QUEUED' };
  }
}
