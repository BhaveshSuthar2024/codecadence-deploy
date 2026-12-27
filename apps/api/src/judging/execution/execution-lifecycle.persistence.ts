import { createHash } from 'node:crypto';

import { Injectable, Optional } from '@nestjs/common';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';
import { DataSource, EntityManager } from 'typeorm';

import type {
  RateLimitCategory,
  RateLimitReservation,
} from '../../common/rate-limiting/rate-limit.types.js';
import { ExecutionEnqueueAttempt } from './entities/execution-enqueue-attempt.entity.js';
import { ExecutionIdempotencyGeneration } from './entities/execution-idempotency-generation.entity.js';
import { ExecutionIdempotencyKey } from './entities/execution-idempotency-key.entity.js';
import { ExecutionLifecycle } from './entities/execution-lifecycle.entity.js';
import type {
  ReconciliationLease,
  ReconciliationOutcome,
  ReconciliationSchedule,
} from './execution-reconciliation.types.js';
import {
  assertConfirmedResult,
  isProviderReference,
  type ConfirmedExecutionResult,
} from './execution-result.js';
import {
  ExecutionEnqueueAttemptState,
  ExecutionIdempotencyGenerationState,
  ExecutionLifecycleState,
  ExecutionProviderPhase,
  type ExecutionAttemptIdentity,
  type AttemptCloseOutcome,
  type LifecycleTransitionOutcome,
  type ReservationClaimOutcome,
} from './execution-lifecycle.types.js';

export interface CreateAttemptInput extends ExecutionAttemptIdentity {
  requestFingerprint?: string;
  dispatch?: { executionId: string; reservationStartedAt: Date };
}

export type CreateKeyedAttemptInput = Omit<
  CreateAttemptInput,
  'idempotencyKeyId' | 'idempotencyKey' | 'idempotencyGeneration'
> & {
  idempotencyKey: string;
  requestFingerprint: string;
};

// Internal attestation from the reservation workflow for this exact old attempt.
// A missing or inconclusive cleanup result must never produce this evidence.
export interface RejectedGenerationFinalizationEvidence {
  finalizationConclusive: true;
  keyId: string;
  generationId: string;
  generation: string;
  enqueueAttemptId: string;
}

export type KeyedAttemptResult =
  | {
      outcome: 'CREATED';
      attempt: ExecutionEnqueueAttempt;
      generationId: string;
      generation: string;
    }
  | {
      outcome: 'REUSED';
      generationId: string;
      generation: string;
      state: ExecutionIdempotencyGenerationState;
    }
  | { outcome: 'CONFLICT'; generationId: string; generation: string }
  | {
      outcome: 'NOT_ELIGIBLE';
      generationId: string;
      generation: string;
      retryAfterAt: Date | null;
    };

export interface CreateLifecycleInput extends ExecutionAttemptIdentity {
  executionId: string;
  idempotencyGenerationId: string | null;
  lifecycleGeneration?: string;
}

export type ProtectedEnqueueIdentity = CreateLifecycleInput & {
  lifecycleGeneration: string;
};

export type ProtectedWorkerIdentity = ProtectedEnqueueIdentity & {
  reservation: RateLimitReservation;
};

export type ProtectedWorkerClaim = ProtectedWorkerIdentity & {
  workerClaimVersion: string;
  workerClaimToken: string;
};

type ProviderAdmission =
  | { status: 'WAITING' | 'FENCED' }
  | { status: 'ACCEPTED'; lifecycle: ExecutionLifecycle };

type WorkerAdmission =
  | ProviderAdmission
  | { status: 'RECOVERY_WAITING'; fencedAt: Date }
  | {
      status: 'TERMINAL';
      finalized: boolean;
      result: ConfirmedExecutionResult;
    };

interface ProtectedRecords {
  attempt: ExecutionEnqueueAttempt;
  generation: ExecutionIdempotencyGeneration | null;
  dispatch: DispatchRecord;
  lifecycle: ExecutionLifecycle;
  reservation: RateLimitReservation;
}

interface TerminalEvidence {
  result: ConfirmedExecutionResult;
  reservation: RateLimitReservation;
  fingerprint: string;
}

export type TerminalRead =
  | { status: 'NOT_ELIGIBLE' | 'FENCED' }
  | { status: 'ALREADY_FINALIZED'; result: ConfirmedExecutionResult }
  | { status: 'READY'; evidence: TerminalEvidence };

export type DurableExecutionStatus =
  | { kind: 'ABSENT' | 'HIDDEN' }
  | { kind: 'FOUND'; state: 'QUEUED' | 'RUNNING' | 'FAILED' }
  | { kind: 'FOUND'; state: 'COMPLETED'; result: ConfirmedExecutionResult };

type OwnershipBlock = 'RESERVATION_NOT_OWNED' | 'RESERVATION_UNAVAILABLE';

type DispatchState =
  | 'PREPARING'
  | 'RATE_REJECTED'
  | 'RESERVATION_UNKNOWN'
  | 'PRE_ENQUEUE_FAILED'
  | 'DISPATCHING'
  | 'ENQUEUED';

type DispatchFailure =
  | { state: 'RATE_REJECTED'; category: RateLimitCategory; retryAfterAt: Date }
  | { state: 'RESERVATION_UNKNOWN' | 'PRE_ENQUEUE_FAILED' };

interface DispatchRecord {
  cleanup_outcome: ReconciliationLease['cleanup'];
  reconcile_after: Date | null;
  reconcile_until: Date | null;
  reconcile_token: string | null;
  reconcile_version: string;
  recovery_claim_version: string | null;
  execution_id: string;
  reservation_started_at: Date;
  state: DispatchState;
}

export interface KeyedDispatchSnapshot extends DispatchRecord {
  enqueue_attempt_id: string;
  reservation_token: string;
  attempt_state: ExecutionEnqueueAttemptState;
  idempotency_key_id: string;
  idempotency_generation: string;
  rejection_category: RateLimitCategory | null;
  rejection_retry_after_at: Date | null;
}

export interface TransitionLifecycleInput {
  executionId: string;
  ownerUserId: string;
  reservationToken: string;
  enqueueOwnerToken: string;
  expectedState: ExecutionLifecycleState;
  expectedLifecycleGeneration: string;
  nextState: ExecutionLifecycleState;
}

export interface ClaimWorkerInput extends ExecutionAttemptIdentity {
  executionId: string;
  idempotencyGenerationId: string | null;
  lifecycleGeneration: string;
  expectedWorkerClaimVersion: string;
  workerClaimToken: string;
}

export interface CleanupVerification {
  generation_count: string;
  invalid_generation_count: string;
  invalid_attempt_count: string;
  invalid_lifecycle_count: string;
  missing_terminal_lifecycle_count: string;
}

export interface ExecutionLifecyclePersistence {
  createKeyedAttempt(
    input: CreateKeyedAttemptInput,
    evidence?: RejectedGenerationFinalizationEvidence,
  ): Promise<KeyedAttemptResult>;
  createUnkeyedAttempt(
    input: CreateAttemptInput,
  ): Promise<ExecutionEnqueueAttempt>;
  lockIdempotencyKey(
    ownerUserId: string,
    idempotencyKey: string,
  ): Promise<ExecutionIdempotencyKey | null>;
  closeAttempt(input: ExecutionAttemptIdentity): Promise<AttemptCloseOutcome>;
  persistRejectedGeneration(input: {
    generationId: string;
    attemptId: string;
    expectedState: ExecutionIdempotencyGenerationState;
    retryAfterAt: Date;
  }): Promise<void>;
  createLifecycle(input: CreateLifecycleInput): Promise<ExecutionLifecycle>;
  transitionLifecycle(
    input: TransitionLifecycleInput,
  ): Promise<LifecycleTransitionOutcome>;
  claimWorker(
    input: ClaimWorkerInput,
    reservation?: RateLimitReservation,
  ): Promise<ReservationClaimOutcome>;
  verifyCleanup(keyId: string): Promise<CleanupVerification>;
  cleanupKey(
    keyId: string,
    lockedCurrentGeneration: string,
    lockedCurrentGenerationId: string,
  ): Promise<void>;
}

@Injectable()
export class ExecutionLifecyclePersistenceService implements ExecutionLifecyclePersistence {
  constructor(
    private readonly dataSource: DataSource,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  async createKeyedAttempt(
    input: CreateKeyedAttemptInput,
    evidence?: RejectedGenerationFinalizationEvidence,
  ): Promise<KeyedAttemptResult> {
    return this.dataSource.transaction(async (manager) => {
      if (!evidence) {
        const headInsert = await this.mutate(
          manager,
          `INSERT INTO execution_idempotency_keys (owner_user_id, idempotency_key)
           VALUES ($1, $2) ON CONFLICT (owner_user_id, idempotency_key) DO NOTHING`,
          [input.ownerUserId, input.idempotencyKey],
        );
        if (headInsert.affected !== 0 && headInsert.affected !== 1) {
          throw new Error(
            'Idempotency key head insertion row count was unexpected.',
          );
        }
      }
      const keyRows = await manager.query(
        `SELECT * FROM execution_idempotency_keys
         WHERE owner_user_id = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [input.ownerUserId, input.idempotencyKey],
      );
      if (keyRows.length !== 1) {
        throw new Error('Idempotency key head was not found.');
      }
      const key = keyRows[0] as ExecutionIdempotencyKey;

      const idempotencyKeyId = key.idempotency_key_id;
      if (
        key.owner_user_id !== input.ownerUserId ||
        key.idempotency_key !== input.idempotencyKey ||
        (evidence &&
          (evidence.keyId !== idempotencyKeyId || !key.current_generation_id))
      ) {
        throw new Error('Idempotency key head identity mismatch.');
      }
      if (key.current_generation_id) {
        const currentRows = await manager.query(
          `SELECT g.*, g.rejection_retry_after_at <= statement_timestamp() AS retry_after_expired
           FROM execution_idempotency_generations g
           WHERE idempotency_generation_id = $1 AND idempotency_key_id = $2
             AND owner_user_id = $3 AND idempotency_key = $4 AND idempotency_generation = $5
           FOR UPDATE`,
          [
            key.current_generation_id,
            idempotencyKeyId,
            key.owner_user_id,
            key.idempotency_key,
            key.current_generation,
          ],
        );
        if (currentRows.length !== 1)
          throw new Error('Current idempotency generation was not found.');
        const current = currentRows[0] as ExecutionIdempotencyGeneration & {
          retry_after_expired: boolean | null;
        };
        if (current.request_fingerprint !== input.requestFingerprint) {
          return {
            outcome: 'CONFLICT',
            generationId: current.idempotency_generation_id,
            generation: current.idempotency_generation,
          };
        }
        if (current.state !== ExecutionIdempotencyGenerationState.REJECTED) {
          return {
            outcome: 'REUSED',
            generationId: current.idempotency_generation_id,
            generation: current.idempotency_generation,
            state: current.state,
          };
        }

        if (
          !(await this.finalizeRejectedGeneration(manager, current, evidence))
        ) {
          return {
            outcome: 'NOT_ELIGIBLE',
            generationId: current.idempotency_generation_id,
            generation: current.idempotency_generation,
            retryAfterAt: current.rejection_retry_after_at,
          };
        }
      }
      const idempotencyGeneration = String(
        BigInt(key.current_generation ?? '0') + 1n,
      );
      const attemptInput: CreateAttemptInput = {
        ...input,
        ownerUserId: key.owner_user_id,
        idempotencyKey: key.idempotency_key,
        idempotencyKeyId,
        idempotencyGeneration,
      };

      const attempt = await this.insertAttempt(manager, attemptInput);
      const generationInsert = await this.mutate(
        manager,
        `INSERT INTO execution_idempotency_generations
          (idempotency_key_id, owner_user_id, idempotency_key, idempotency_generation,
           enqueue_attempt_id, rate_limit_action, reservation_token, enqueue_owner_token,
           request_fingerprint, state)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'RESERVING')
         RETURNING idempotency_generation_id`,
        [
          idempotencyKeyId,
          key.owner_user_id,
          key.idempotency_key,
          idempotencyGeneration,
          attempt.enqueue_attempt_id,
          input.rateLimitAction,
          input.reservationToken,
          input.enqueueOwnerToken,
          input.requestFingerprint,
        ],
      );

      if (
        generationInsert.affected !== 1 ||
        generationInsert.records.length !== 1
      ) {
        throw new Error('Generation creation was not confirmed.');
      }
      const generationId = generationInsert.records[0]
        .idempotency_generation_id as string;
      const headUpdate = await this.mutate(
        manager,
        `UPDATE execution_idempotency_keys
         SET current_generation = $2, current_generation_id = $3, updated_at = now()
         WHERE idempotency_key_id = $1
           AND current_generation IS NOT DISTINCT FROM $4
           AND current_generation_id IS NOT DISTINCT FROM $5
         RETURNING idempotency_key_id`,
        [
          idempotencyKeyId,
          idempotencyGeneration,
          generationId,
          key.current_generation ?? null,
          key.current_generation_id ?? null,
        ],
      );
      if (headUpdate.affected !== 1) {
        throw new Error('Idempotency head update was fenced.');
      }
      return {
        outcome: 'CREATED',
        attempt,
        generationId,
        generation: idempotencyGeneration,
      };
    });
  }

  async createUnkeyedAttempt(
    input: CreateAttemptInput,
  ): Promise<ExecutionEnqueueAttempt> {
    if (
      input.idempotencyKeyId ||
      input.idempotencyKey ||
      input.idempotencyGeneration
    ) {
      throw new Error('Unkeyed attempts cannot contain idempotency identity.');
    }
    return this.dataSource.transaction((manager) =>
      this.insertAttempt(manager, input),
    );
  }

  async lockIdempotencyKey(
    ownerUserId: string,
    idempotencyKey: string,
  ): Promise<ExecutionIdempotencyKey | null> {
    return this.dataSource.transaction(async (manager) => {
      const headInsert = await this.mutate(
        manager,
        `INSERT INTO execution_idempotency_keys (owner_user_id, idempotency_key)
         VALUES ($1, $2) ON CONFLICT (owner_user_id, idempotency_key) DO NOTHING`,
        [ownerUserId, idempotencyKey],
      );
      if (headInsert.affected !== 0 && headInsert.affected !== 1) {
        throw new Error(
          'Idempotency key head insertion row count was unexpected.',
        );
      }
      return this.lockKeyByOwnerAndValue(manager, ownerUserId, idempotencyKey);
    });
  }

  async resolveIdempotencyRequest(
    ownerUserId: string,
    idempotencyKey: string,
    requestFingerprint: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const key = await this.lockKeyByOwnerAndValue(
        manager,
        ownerUserId,
        idempotencyKey,
      );
      if (!key) throw new Error('Idempotency key head was not found.');
      if (!key.current_generation_id) {
        return { key, currentGeneration: null, fingerprintMatches: false };
      }
      const rows = await manager.query(
        `SELECT * FROM execution_idempotency_generations
         WHERE idempotency_generation_id = $1
           AND idempotency_key_id = $2
           AND idempotency_generation = $3
         FOR UPDATE`,
        [
          key.current_generation_id,
          key.idempotency_key_id,
          key.current_generation,
        ],
      );
      const currentGeneration =
        (rows[0] as ExecutionIdempotencyGeneration | undefined) ?? null;
      return {
        key,
        currentGeneration,
        fingerprintMatches:
          currentGeneration?.request_fingerprint === requestFingerprint,
      };
    });
  }

  async closeAttempt(
    input: ExecutionAttemptIdentity,
  ): Promise<AttemptCloseOutcome> {
    return this.dataSource.transaction(async (manager) => {
      const rows = await manager.query(
        `SELECT * FROM execution_enqueue_attempts WHERE enqueue_attempt_id = $1 FOR UPDATE`,
        [input.enqueueAttemptId],
      );
      if (rows.length !== 1) return 'NOT_FOUND';
      const attempt = rows[0] as ExecutionEnqueueAttempt;
      if (
        !this.matchesIdentity(
          attempt as unknown as Record<string, unknown>,
          input,
        )
      )
        return 'IDENTITY_MISMATCH';
      if (attempt.state === ExecutionEnqueueAttemptState.CLOSED)
        return 'ALREADY_CLOSED';
      const closed = await this.mutate(
        manager,
        `UPDATE execution_enqueue_attempts SET state = 'CLOSED', closed_at = now()
         WHERE enqueue_attempt_id = $1 AND owner_user_id = $2
           AND rate_limit_action = $3 AND reservation_token = $4
           AND enqueue_owner_token = $5
           AND idempotency_key_id IS NOT DISTINCT FROM $6
           AND idempotency_key IS NOT DISTINCT FROM $7
           AND idempotency_generation IS NOT DISTINCT FROM $8
           AND state = 'OPEN' RETURNING enqueue_attempt_id`,
        [
          input.enqueueAttemptId,
          input.ownerUserId,
          input.rateLimitAction,
          input.reservationToken,
          input.enqueueOwnerToken,
          input.idempotencyKeyId,
          input.idempotencyKey,
          input.idempotencyGeneration,
        ],
      );
      if (closed.affected === 0) return 'IDENTITY_MISMATCH';
      if (closed.affected !== 1)
        throw new Error('Attempt closure row count was unexpected.');
      return 'CLOSED';
    });
  }

  async persistRejectedGeneration(input: {
    generationId: string;
    attemptId: string;
    expectedState: ExecutionIdempotencyGenerationState;
    retryAfterAt: Date;
  }): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const result = await this.mutate(
        manager,
        `UPDATE execution_idempotency_generations
         SET state = 'REJECTED', rejection_retry_after_at = $3
         WHERE idempotency_generation_id = $1
           AND enqueue_attempt_id = $2
           AND state = $4
         RETURNING idempotency_generation_id`,
        [
          input.generationId,
          input.attemptId,
          input.retryAfterAt,
          input.expectedState,
        ],
      );
      if (result.affected !== 1)
        throw new Error('Rejected generation fencing failed.');
    });
  }

  async createLifecycle(
    input: CreateLifecycleInput,
  ): Promise<ExecutionLifecycle> {
    return this.dataSource.transaction(async (manager) => {
      const keyed = input.idempotencyKeyId !== null;
      const allKeyFieldsPresent =
        input.idempotencyKeyId !== null &&
        input.idempotencyKey !== null &&
        input.idempotencyGeneration !== null &&
        input.idempotencyGenerationId !== null;
      if (keyed !== allKeyFieldsPresent)
        throw new Error('Incomplete idempotency identity.');
      if (keyed) {
        const keyRows = await manager.query(
          `SELECT * FROM execution_idempotency_keys WHERE idempotency_key_id = $1 FOR UPDATE`,
          [input.idempotencyKeyId],
        );
        if (
          keyRows.length !== 1 ||
          keyRows[0].current_generation_id !== input.idempotencyGenerationId ||
          String(keyRows[0].current_generation) !== input.idempotencyGeneration
        ) {
          throw new Error('Lifecycle generation is stale.');
        }
        const generation = await manager.query(
          `SELECT * FROM execution_idempotency_generations WHERE idempotency_generation_id = $1 FOR UPDATE`,
          [input.idempotencyGenerationId],
        );
        if (
          generation.length !== 1 ||
          !this.matchesIdentity(generation[0], input) ||
          generation[0].idempotency_generation_id !==
            input.idempotencyGenerationId
        ) {
          throw new Error('Lifecycle generation identity mismatch.');
        }
      }
      const attemptRows = await manager.query(
        `SELECT * FROM execution_enqueue_attempts WHERE enqueue_attempt_id = $1 FOR UPDATE`,
        [input.enqueueAttemptId],
      );
      if (attemptRows.length !== 1)
        throw new Error('Enqueue attempt was not found.');
      if (
        !this.matchesIdentity(
          attemptRows[0] as Record<string, unknown>,
          input,
        ) ||
        attemptRows[0].state !== ExecutionEnqueueAttemptState.OPEN
      ) {
        throw new Error('Enqueue attempt is closed or fenced.');
      }
      const lifecycleGeneration = input.lifecycleGeneration ?? '1';
      const inserted = await this.mutate(
        manager,
        `INSERT INTO execution_lifecycles
          (execution_id, enqueue_attempt_id, owner_user_id, rate_limit_action, reservation_token,
           enqueue_owner_token, idempotency_key_id, idempotency_key, idempotency_generation,
           idempotency_generation_id, lifecycle_generation, state, provider_phase, worker_claim_version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PENDING_ENQUEUE','NOT_SUBMITTED',0)
         RETURNING *`,
        [
          input.executionId,
          input.enqueueAttemptId,
          input.ownerUserId,
          input.rateLimitAction,
          input.reservationToken,
          input.enqueueOwnerToken,
          input.idempotencyKeyId,
          input.idempotencyKey,
          input.idempotencyGeneration,
          input.idempotencyGenerationId,
          lifecycleGeneration,
        ],
      );
      const record = inserted.records[0];
      if (
        inserted.affected !== 1 ||
        inserted.records.length !== 1 ||
        !record ||
        !this.matchesIdentity(record, input) ||
        record.execution_id !== input.executionId ||
        record.idempotency_generation_id !== input.idempotencyGenerationId ||
        record.lifecycle_generation !== lifecycleGeneration ||
        record.state !== ExecutionLifecycleState.PENDING_ENQUEUE ||
        record.provider_phase !== ExecutionProviderPhase.NOT_SUBMITTED ||
        record.worker_claim_version !== '0' ||
        record.worker_claim_token !== null
      ) {
        throw new Error(
          'Lifecycle insertion did not return the expected record.',
        );
      }
      return manager.create(ExecutionLifecycle, record);
    });
  }

  async getKeyedDispatch(
    ownerUserId: string,
    key: string,
    generationId: string,
  ): Promise<KeyedDispatchSnapshot | null> {
    const rows = await this.dataSource.query(
      `SELECT d.execution_id, d.reservation_started_at, d.state, d.rejection_category,
              g.rejection_retry_after_at, g.idempotency_generation, g.idempotency_key_id,
              a.enqueue_attempt_id, a.reservation_token, a.state AS attempt_state
       FROM execution_idempotency_keys k
       JOIN execution_idempotency_generations g
         ON g.idempotency_generation_id = k.current_generation_id
       JOIN execution_enqueue_attempts a ON a.enqueue_attempt_id = g.enqueue_attempt_id
       JOIN execution_enqueue_dispatches d ON d.enqueue_attempt_id = a.enqueue_attempt_id
       WHERE k.owner_user_id = $1 AND k.idempotency_key = $2
         AND k.current_generation_id = $3`,
      [ownerUserId, key, generationId],
    );
    return rows[0] ?? null;
  }

  /** Closed-admission lookup: one MVCC SELECT, no key locks, generations or writes. */
  async readCommittedReplay(
    ownerUserId: string,
    key: string,
  ): Promise<{
    execution_id: string;
    request_fingerprint: string;
    state: string;
  } | null> {
    this.runtime?.assertDatabaseRead(this.dataSource);
    const rows = await this.dataSource.query(
      `SELECT g.request_fingerprint,d.execution_id,d.state
      FROM execution_idempotency_keys k JOIN execution_idempotency_generations g
        ON g.idempotency_generation_id=k.current_generation_id AND g.idempotency_key_id=k.idempotency_key_id
      LEFT JOIN execution_enqueue_dispatches d ON d.enqueue_attempt_id=g.enqueue_attempt_id
      WHERE k.owner_user_id=$1 AND k.idempotency_key=$2 AND g.owner_user_id=k.owner_user_id AND g.idempotency_key=k.idempotency_key`,
      [ownerUserId, key],
    );
    return rows[0] ?? null;
  }

  async closeProtectedEnqueue(
    input: ProtectedEnqueueIdentity,
    failure: DispatchFailure,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockProtectedEnqueue(
        manager,
        input,
        ExecutionEnqueueAttemptState.OPEN,
        'PREPARING',
      );
      const closed = await this.mutate(
        manager,
        `UPDATE execution_enqueue_attempts SET state = 'CLOSED', closed_at = now()
         WHERE enqueue_attempt_id = $1 AND state = 'OPEN'`,
        [input.enqueueAttemptId],
      );
      if (closed.affected !== 1)
        throw new Error('Protected enqueue closure was fenced.');

      const category =
        failure.state === 'RATE_REJECTED' ? failure.category : null;
      const dispatch = await this.mutate(
        manager,
        `UPDATE execution_enqueue_dispatches SET state = $3, rejection_category = $4
         WHERE enqueue_attempt_id = $1 AND execution_id = $2 AND state = 'PREPARING'`,
        [input.enqueueAttemptId, input.executionId, failure.state, category],
      );
      if (dispatch.affected !== 1)
        throw new Error('Protected enqueue failure was fenced.');

      if (input.idempotencyGenerationId && failure.state === 'RATE_REJECTED') {
        const rejected = await this.mutate(
          manager,
          `UPDATE execution_idempotency_generations
           SET state = 'REJECTED', rejection_retry_after_at = $3
           WHERE idempotency_generation_id = $1 AND enqueue_attempt_id = $2
             AND state = 'RESERVING'`,
          [
            input.idempotencyGenerationId,
            input.enqueueAttemptId,
            failure.retryAfterAt,
          ],
        );
        if (rejected.affected !== 1)
          throw new Error('Protected generation rejection was fenced.');
      }
    });
  }

  async recordProtectedCleanup(
    input: ProtectedEnqueueIdentity,
    failureState: 'RESERVATION_UNKNOWN' | 'PRE_ENQUEUE_FAILED',
    outcome: 'CANCELED' | 'ROLLED_BACK',
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockProtectedEnqueue(
        manager,
        input,
        ExecutionEnqueueAttemptState.CLOSED,
        failureState,
      );
      const cleanup = await this.mutate(
        manager,
        `UPDATE execution_enqueue_dispatches SET cleanup_outcome = $3
         WHERE enqueue_attempt_id = $1 AND execution_id = $2
           AND (cleanup_outcome IS NULL OR cleanup_outcome = $3)`,
        [input.enqueueAttemptId, input.executionId, outcome],
      );
      if (cleanup.affected !== 1)
        throw new Error('Protected cleanup was fenced.');
    });
  }

  async beginProtectedDispatch(input: ProtectedEnqueueIdentity): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockProtectedEnqueue(
        manager,
        input,
        ExecutionEnqueueAttemptState.OPEN,
        'PREPARING',
      );
      await this.lockPendingLifecycle(manager, input);
      const started = await this.mutate(
        manager,
        `UPDATE execution_enqueue_dispatches SET state = 'DISPATCHING'
         WHERE enqueue_attempt_id = $1 AND execution_id = $2 AND state = 'PREPARING'`,
        [input.enqueueAttemptId, input.executionId],
      );
      if (started.affected !== 1) throw new Error('Dispatch start was fenced.');
    });
  }

  async finishProtectedDispatch(
    input: ProtectedEnqueueIdentity,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockProtectedEnqueue(
        manager,
        input,
        ExecutionEnqueueAttemptState.OPEN,
        'DISPATCHING',
      );
      await this.lockPendingLifecycle(manager, input);
      await this.commitDispatchAcceptance(manager, input);
    });
  }

  private async commitDispatchAcceptance(
    manager: EntityManager,
    input: ProtectedEnqueueIdentity,
  ): Promise<void> {
    const lifecycle = await this.mutate(
      manager,
      `UPDATE execution_lifecycles SET state = 'ENQUEUED', updated_at = now()
       WHERE execution_id = $1 AND enqueue_attempt_id = $2
         AND lifecycle_generation = $3 AND state = 'PENDING_ENQUEUE'`,
      [input.executionId, input.enqueueAttemptId, input.lifecycleGeneration],
    );
    if (lifecycle.affected !== 1)
      throw new Error('Dispatch lifecycle update was fenced.');
    if (input.idempotencyGenerationId) {
      const active = await this.mutate(
        manager,
        `UPDATE execution_idempotency_generations SET state = 'ACTIVE'
         WHERE idempotency_generation_id = $1 AND enqueue_attempt_id = $2 AND state = 'RESERVING'`,
        [input.idempotencyGenerationId, input.enqueueAttemptId],
      );
      if (active.affected !== 1)
        throw new Error('Dispatch activation was fenced.');
    }
    const finished = await this.mutate(
      manager,
      `UPDATE execution_enqueue_dispatches SET state = 'ENQUEUED'
       WHERE enqueue_attempt_id = $1 AND execution_id = $2 AND state = 'DISPATCHING'`,
      [input.enqueueAttemptId, input.executionId],
    );
    if (finished.affected !== 1)
      throw new Error('Dispatch completion was fenced.');
  }

  private async lockProtectedEnqueue(
    manager: EntityManager,
    input: ProtectedEnqueueIdentity,
    attemptState: ExecutionEnqueueAttemptState,
    dispatchState: DispatchState,
  ): Promise<void> {
    if (input.idempotencyKeyId) {
      const keys = await manager.query(
        `SELECT 1 FROM execution_idempotency_keys
         WHERE idempotency_key_id = $1 AND owner_user_id = $2 AND idempotency_key = $3
           AND current_generation_id = $4 AND current_generation = $5 FOR UPDATE`,
        [
          input.idempotencyKeyId,
          input.ownerUserId,
          input.idempotencyKey,
          input.idempotencyGenerationId,
          input.idempotencyGeneration,
        ],
      );
      if (keys.length !== 1) throw new Error('Dispatch key head was fenced.');
      const generations = await manager.query(
        `SELECT * FROM execution_idempotency_generations
         WHERE idempotency_generation_id = $1 AND state = 'RESERVING' FOR UPDATE`,
        [input.idempotencyGenerationId],
      );
      if (
        generations.length !== 1 ||
        !this.matchesIdentity(generations[0], input)
      ) {
        throw new Error('Dispatch generation was fenced.');
      }
    } else if (
      input.idempotencyGenerationId !== null ||
      input.idempotencyKey !== null ||
      input.idempotencyGeneration !== null
    ) {
      throw new Error('Dispatch idempotency identity was incomplete.');
    }
    const attempts = await manager.query(
      'SELECT * FROM execution_enqueue_attempts WHERE enqueue_attempt_id = $1 FOR UPDATE',
      [input.enqueueAttemptId],
    );
    if (
      attempts.length !== 1 ||
      attempts[0].state !== attemptState ||
      !this.matchesIdentity(attempts[0], input)
    ) {
      throw new Error('Dispatch attempt was fenced.');
    }
    const journal = await manager.query(
      `SELECT 1 FROM execution_enqueue_dispatches
       WHERE enqueue_attempt_id = $1 AND execution_id = $2 AND state = $3 FOR UPDATE`,
      [input.enqueueAttemptId, input.executionId, dispatchState],
    );
    if (journal.length !== 1) throw new Error('Dispatch state was fenced.');
  }

  private async lockPendingLifecycle(
    manager: EntityManager,
    input: ProtectedEnqueueIdentity,
  ): Promise<void> {
    const rows = await manager.query(
      `SELECT * FROM execution_lifecycles WHERE execution_id = $1
         AND lifecycle_generation = $2 AND state = 'PENDING_ENQUEUE' FOR UPDATE`,
      [input.executionId, input.lifecycleGeneration],
    );
    if (
      rows.length !== 1 ||
      !this.matchesIdentity(rows[0], input) ||
      rows[0].idempotency_generation_id !== input.idempotencyGenerationId
    ) {
      throw new Error('Dispatch lifecycle was fenced.');
    }
  }

  async transitionLifecycle(
    input: TransitionLifecycleInput,
  ): Promise<LifecycleTransitionOutcome> {
    const allowed: Record<ExecutionLifecycleState, ExecutionLifecycleState[]> =
      {
        [ExecutionLifecycleState.PENDING_ENQUEUE]: [
          ExecutionLifecycleState.ENQUEUED,
        ],
        [ExecutionLifecycleState.ENQUEUED]: [
          ExecutionLifecycleState.RECLAIMING,
        ],
        [ExecutionLifecycleState.CLAIMED]: [],
        [ExecutionLifecycleState.TERMINAL_PENDING]: [],
        [ExecutionLifecycleState.RECLAIMING]: [
          ExecutionLifecycleState.ENQUEUED,
        ],
        [ExecutionLifecycleState.RELEASED]: [],
      };
    if (!allowed[input.expectedState].includes(input.nextState))
      return 'ILLEGAL_TRANSITION';
    await this.dataSource.transaction(async (manager) => {
      const result = await this.mutate(
        manager,
        `UPDATE execution_lifecycles
         SET state = $6, updated_at = now()
         WHERE execution_id = $1 AND owner_user_id = $2
           AND reservation_token = $3 AND enqueue_owner_token = $4
           AND state = $5 AND lifecycle_generation = $7
           AND (($5 = 'PENDING_ENQUEUE' AND $6 = 'ENQUEUED')
             OR ($5 = 'ENQUEUED' AND $6 = 'RECLAIMING')
             OR ($5 = 'RECLAIMING' AND $6 = 'ENQUEUED'))
         RETURNING execution_id`,

        [
          input.executionId,
          input.ownerUserId,
          input.reservationToken,
          input.enqueueOwnerToken,
          input.expectedState,
          input.nextState,
          input.expectedLifecycleGeneration,
        ],
      );
      if (result.affected !== 1)
        throw new Error('Lifecycle transition was fenced.');
    });
    return 'TRANSITIONED';
  }

  async claimWorker(
    input: ClaimWorkerInput,
    reservation?: RateLimitReservation,
  ): Promise<ReservationClaimOutcome> {
    return this.dataSource.transaction(async (manager) => {
      let lifecycleRows: ExecutionLifecycle[];
      if (reservation) {
        const admission = await this.lockWorkerAdmission(manager, {
          ...input,
          reservation,
        });
        if (
          admission.status !== 'ACCEPTED' ||
          (admission.lifecycle.provider_phase !==
            ExecutionProviderPhase.NOT_SUBMITTED &&
            admission.lifecycle.provider_phase !==
              ExecutionProviderPhase.SUBMITTED)
        ) {
          return 'STALE';
        }
        lifecycleRows = [admission.lifecycle];
      } else {
        if (input.idempotencyKeyId) {
          await this.lockKey(manager, input.idempotencyKeyId);
          await manager.query(
            `SELECT 1 FROM execution_idempotency_generations WHERE idempotency_generation_id = $1 FOR UPDATE`,
            [input.idempotencyGenerationId],
          );
        }
        await manager.query(
          `SELECT 1 FROM execution_enqueue_attempts WHERE enqueue_attempt_id = $1 FOR UPDATE`,
          [input.enqueueAttemptId],
        );

        lifecycleRows = await manager.query(
          `SELECT state, lifecycle_generation, worker_claim_version, worker_claim_token
         FROM execution_lifecycles WHERE execution_id = $1 FOR UPDATE`,
          [input.executionId],
        );
      }
      if (lifecycleRows.length !== 1) return 'NOT_FOUND';
      const lifecycle = lifecycleRows[0] as ExecutionLifecycle;
      if (
        lifecycle.state !== ExecutionLifecycleState.ENQUEUED ||
        lifecycle.lifecycle_generation !== input.lifecycleGeneration ||
        lifecycle.worker_claim_version !== input.expectedWorkerClaimVersion
      )
        return 'STALE';
      if (lifecycle.worker_claim_token === input.workerClaimToken)
        return 'TOKEN_REUSED';

      const previousVersion = lifecycle.worker_claim_version;
      const nextVersion = String(BigInt(previousVersion) + 1n);
      const result = await this.mutate(
        manager,
        `UPDATE execution_lifecycles l
         SET state = 'CLAIMED', worker_claim_version = $10,
             worker_claim_token = $9, updated_at = now()
         WHERE l.execution_id = $1 AND l.owner_user_id = $2
           AND l.rate_limit_action = $3 AND l.reservation_token = $4
           AND l.enqueue_attempt_id = $5 AND l.enqueue_owner_token = $6
           AND l.idempotency_key_id IS NOT DISTINCT FROM $7
           AND l.idempotency_generation_id IS NOT DISTINCT FROM $8
           AND l.state = 'ENQUEUED'
           AND l.lifecycle_generation = $11
           AND l.worker_claim_version = $12
           AND l.worker_claim_token IS DISTINCT FROM $9
           AND l.idempotency_key IS NOT DISTINCT FROM $13
           AND l.idempotency_generation IS NOT DISTINCT FROM $14
           AND EXISTS (
             SELECT 1 FROM execution_enqueue_attempts a
             WHERE a.enqueue_attempt_id = l.enqueue_attempt_id
               AND a.owner_user_id = l.owner_user_id
               AND a.rate_limit_action = l.rate_limit_action
               AND a.reservation_token = l.reservation_token
               AND a.enqueue_owner_token = l.enqueue_owner_token
               AND a.idempotency_key_id IS NOT DISTINCT FROM l.idempotency_key_id
               AND a.idempotency_key IS NOT DISTINCT FROM l.idempotency_key
               AND a.idempotency_generation IS NOT DISTINCT FROM l.idempotency_generation
               AND a.state = 'OPEN'
           )
           AND ($7::uuid IS NULL OR EXISTS (
             SELECT 1 FROM execution_idempotency_keys k
             WHERE k.idempotency_key_id = $7
               AND k.current_generation_id = $8
               AND k.current_generation = l.idempotency_generation
           ))
         RETURNING l.execution_id`,
        [
          input.executionId,
          input.ownerUserId,
          input.rateLimitAction,
          input.reservationToken,
          input.enqueueAttemptId,
          input.enqueueOwnerToken,
          input.idempotencyKeyId,
          input.idempotencyGenerationId,
          input.workerClaimToken,
          nextVersion,
          input.lifecycleGeneration,
          previousVersion,
          input.idempotencyKey,
          input.idempotencyGeneration,
        ],
      );
      if (result.affected === 0) return 'STALE';
      if (result.affected !== 1)
        throw new Error('Worker claim row count was unexpected.');
      return 'CLAIMED';
    });
  }

  async readWorkerAdmission(
    input: ProtectedWorkerIdentity,
  ): Promise<WorkerAdmission> {
    return this.dataSource.transaction(async (manager) => {
      const records = await this.lockProtectedRecords(manager, input);
      if (
        records?.lifecycle.state === ExecutionLifecycleState.RECLAIMING &&
        records.attempt.state === ExecutionEnqueueAttemptState.OPEN &&
        records.dispatch.state === 'ENQUEUED' &&
        (!records.generation ||
          records.generation.state ===
            ExecutionIdempotencyGenerationState.ACTIVE) &&
        records.dispatch.recovery_claim_version ===
          records.lifecycle.worker_claim_version
      ) {
        return {
          status: 'RECOVERY_WAITING',
          fencedAt: records.lifecycle.updated_at,
        };
      }
      if (
        records &&
        (records.lifecycle.state === ExecutionLifecycleState.RELEASED ||
          records.lifecycle.state === ExecutionLifecycleState.TERMINAL_PENDING)
      ) {
        const terminal = this.assessTerminal(records);
        if (
          terminal.status === 'READY' ||
          terminal.status === 'ALREADY_FINALIZED'
        ) {
          return {
            status: 'TERMINAL',
            finalized: terminal.status === 'ALREADY_FINALIZED',
            result:
              terminal.status === 'READY'
                ? terminal.evidence.result
                : terminal.result,
          };
        }
        return { status: 'FENCED' };
      }
      return this.providerAdmission(records);
    });
  }

  private async lockWorkerAdmission(
    manager: EntityManager,
    input: ProtectedWorkerIdentity,
  ): Promise<ProviderAdmission> {
    return this.providerAdmission(
      await this.lockProtectedRecords(manager, input),
    );
  }

  private providerAdmission(
    records: ProtectedRecords | null,
  ): ProviderAdmission {
    if (!records || records.attempt.state !== ExecutionEnqueueAttemptState.OPEN)
      return { status: 'FENCED' };
    const { lifecycle, dispatch, generation } = records;
    if (
      lifecycle.state === ExecutionLifecycleState.PENDING_ENQUEUE &&
      (dispatch.state === 'DISPATCHING' || dispatch.state === 'PREPARING') &&
      (!generation ||
        generation.state === ExecutionIdempotencyGenerationState.RESERVING)
    ) {
      return { status: 'WAITING' };
    }
    if (
      dispatch.state !== 'ENQUEUED' ||
      (generation &&
        generation.state !== ExecutionIdempotencyGenerationState.ACTIVE) ||
      lifecycle.state === ExecutionLifecycleState.PENDING_ENQUEUE ||
      lifecycle.state === ExecutionLifecycleState.RELEASED
    )
      return { status: 'FENCED' };
    return { status: 'ACCEPTED', lifecycle };
  }

  private async lockDispatchRecords(
    manager: EntityManager,
    input: ProtectedWorkerIdentity,
  ): Promise<Omit<ProtectedRecords, 'lifecycle'> | null> {
    let generation: ExecutionIdempotencyGeneration | null = null;
    if (input.idempotencyKeyId) {
      const keys = await manager.query(
        `SELECT 1 FROM execution_idempotency_keys
         WHERE idempotency_key_id = $1 AND owner_user_id = $2 AND idempotency_key = $3
           AND current_generation_id = $4 AND current_generation = $5 FOR UPDATE`,
        [
          input.idempotencyKeyId,
          input.ownerUserId,
          input.idempotencyKey,
          input.idempotencyGenerationId,
          input.idempotencyGeneration,
        ],
      );
      if (keys.length !== 1) return null;
      const generations = await manager.query(
        `SELECT * FROM execution_idempotency_generations
         WHERE idempotency_generation_id = $1 FOR UPDATE`,
        [input.idempotencyGenerationId],
      );
      if (
        generations.length !== 1 ||
        !this.matchesIdentity(generations[0], input)
      )
        return null;
      generation = generations[0] as ExecutionIdempotencyGeneration;
    } else if (
      input.idempotencyGenerationId !== null ||
      input.idempotencyKey !== null ||
      input.idempotencyGeneration !== null
    )
      return null;

    const attempts = await manager.query(
      'SELECT * FROM execution_enqueue_attempts WHERE enqueue_attempt_id = $1 FOR UPDATE',
      [input.enqueueAttemptId],
    );
    if (attempts.length !== 1 || !this.matchesIdentity(attempts[0], input))
      return null;

    const dispatches = await manager.query(
      `SELECT * FROM execution_enqueue_dispatches
       WHERE enqueue_attempt_id = $1 AND execution_id = $2 FOR UPDATE`,
      [input.enqueueAttemptId, input.executionId],
    );
    if (dispatches.length !== 1) return null;
    const dispatch = dispatches[0] as DispatchRecord;
    const timestamp = dispatch.reservation_started_at.toISOString();
    const dayWindowId = timestamp.slice(0, 10).replaceAll('-', '');
    if (
      input.reservation.action !== input.rateLimitAction ||
      input.reservation.userId !== input.ownerUserId ||
      input.reservation.token !== input.reservationToken ||
      input.reservation.dayWindowId !== dayWindowId ||
      input.reservation.hourWindowId !== dayWindowId + timestamp.slice(11, 13)
    )
      return null;

    return {
      attempt: attempts[0] as ExecutionEnqueueAttempt,
      generation,
      dispatch,
      reservation: {
        action: input.rateLimitAction,
        userId: input.ownerUserId,
        token: input.reservationToken,
        dayWindowId,
        hourWindowId: dayWindowId + timestamp.slice(11, 13),
      },
    };
  }

  private async lockProtectedRecords(
    manager: EntityManager,
    input: ProtectedWorkerIdentity,
  ): Promise<ProtectedRecords | null> {
    const records = await this.lockDispatchRecords(manager, input);
    if (!records) return null;
    const lifecycle = await this.lockReconciliationLifecycle(manager, input);
    return lifecycle ? { ...records, lifecycle } : null;
  }

  // Undefined denotes conflicting identity. Null denotes a genuinely absent lifecycle.
  private async lockReconciliationLifecycle(
    manager: EntityManager,
    input: ProtectedWorkerIdentity,
  ): Promise<ExecutionLifecycle | null | undefined> {
    const rows = await manager.query(
      'SELECT * FROM execution_lifecycles WHERE execution_id = $1 FOR UPDATE',
      [input.executionId],
    );
    if (rows.length === 0) return null;
    if (
      rows.length !== 1 ||
      rows[0].execution_id !== input.executionId ||
      !this.matchesIdentity(rows[0], input) ||
      rows[0].idempotency_generation_id !== input.idempotencyGenerationId ||
      rows[0].lifecycle_generation !== input.lifecycleGeneration
    )
      return undefined;
    return rows[0] as ExecutionLifecycle;
  }

  async listReconciliationCandidates(limit: number): Promise<string[]> {
    return this.reconciliationTransaction(async (manager) => {
      const rows: { enqueue_attempt_id: string }[] = await manager.query(
        `SELECT d.enqueue_attempt_id FROM execution_enqueue_dispatches d
         JOIN execution_enqueue_attempts a USING (enqueue_attempt_id)
         WHERE d.reconcile_after <= statement_timestamp()
           AND (a.idempotency_key_id IS NULL OR EXISTS (
             SELECT 1 FROM execution_idempotency_keys k JOIN execution_idempotency_generations g
               ON g.idempotency_generation_id = k.current_generation_id
             WHERE k.idempotency_key_id = a.idempotency_key_id
               AND g.enqueue_attempt_id = d.enqueue_attempt_id
           ))
         ORDER BY d.reconcile_after, d.enqueue_attempt_id LIMIT $1`,
        [limit],
      );
      return rows.map((row) => row.enqueue_attempt_id);
    });
  }

  async readDurableExecutionStatus(
    executionId: string,
    ownerUserId: string,
  ): Promise<DurableExecutionStatus> {
    const [record] = await this.dataSource.query(
      `SELECT a.owner_user_id = $2 AS owned, a.state AS attempt_state, d.state AS dispatch_state,
              d.cleanup_outcome, l.state, l.provider_phase, l.result_status,
              l.stdout, l.stderr, l.compilation_output, l.execution_time_ms, l.memory_kb,
              (l.state = 'RELEASED' AND l.retention_expires_at <= statement_timestamp()) AS expired
       FROM execution_enqueue_dispatches d JOIN execution_enqueue_attempts a USING (enqueue_attempt_id)
       LEFT JOIN execution_lifecycles l ON l.execution_id = d.execution_id
         AND l.enqueue_attempt_id = a.enqueue_attempt_id AND l.owner_user_id = a.owner_user_id
         AND l.owner_user_id = $2
       WHERE d.execution_id = $1`,
      [executionId, ownerUserId],
    );
    if (!record) return { kind: 'ABSENT' };
    if (!record.owned || record.expired) return { kind: 'HIDDEN' };
    const lifecycle = record.state as ExecutionLifecycleState | null;
    if (record.dispatch_state === 'ENQUEUED' && lifecycle === null) {
      return { kind: 'HIDDEN' };
    }
    if (
      lifecycle === ExecutionLifecycleState.TERMINAL_PENDING ||
      lifecycle === ExecutionLifecycleState.RELEASED
    ) {
      if (
        record.dispatch_state !== 'ENQUEUED' ||
        record.provider_phase !== ExecutionProviderPhase.TERMINAL_CONFIRMED
      )
        throw new Error(
          'Durable execution status has inconsistent terminal evidence.',
        );
      const result = {
        status: record.result_status,
        stdout: record.stdout,
        stderr: record.stderr,
        compilationOutput: record.compilation_output,
        executionTimeMs: record.execution_time_ms,
        memoryKb: record.memory_kb,
      } as ConfirmedExecutionResult;
      assertConfirmedResult(result);
      return { kind: 'FOUND', state: 'COMPLETED', result };
    }
    if (
      record.attempt_state === 'CLOSED' &&
      (record.dispatch_state === 'RATE_REJECTED' ||
        (['PRE_ENQUEUE_FAILED', 'RESERVATION_UNKNOWN'].includes(
          record.dispatch_state,
        ) &&
          record.cleanup_outcome))
    ) {
      return { kind: 'FOUND', state: 'FAILED' };
    }
    if (
      lifecycle === ExecutionLifecycleState.CLAIMED ||
      lifecycle === ExecutionLifecycleState.RECLAIMING ||
      record.provider_phase === ExecutionProviderPhase.OUTCOME_UNKNOWN
    )
      return { kind: 'FOUND', state: 'RUNNING' };
    return { kind: 'FOUND', state: 'QUEUED' };
  }

  async acquireReconciliation(
    attemptId: string,
    token: string,
    leaseMs: number,
  ): Promise<ReconciliationLease | null> {
    return this.reconciliationTransaction(async (manager) => {
      // An unlocked lookup supplies identity hints only. All mutable evidence
      // and current-key membership are checked again under ordered locks.
      const hints = await manager.query(
        `SELECT a.*, d.execution_id, d.reservation_started_at, g.idempotency_generation_id,
                l.lifecycle_generation
         FROM execution_enqueue_attempts a JOIN execution_enqueue_dispatches d USING (enqueue_attempt_id)
         LEFT JOIN execution_idempotency_keys k ON k.idempotency_key_id = a.idempotency_key_id
         LEFT JOIN execution_idempotency_generations g ON g.idempotency_generation_id = k.current_generation_id
           AND g.enqueue_attempt_id = a.enqueue_attempt_id
         LEFT JOIN execution_lifecycles l ON l.execution_id = d.execution_id
         WHERE a.enqueue_attempt_id = $1`,
        [attemptId],
      );
      if (hints.length !== 1) return null;
      const hint = hints[0];
      const date = (hint.reservation_started_at as Date).toISOString();
      const day = date.slice(0, 10).replaceAll('-', '');
      const identity: ProtectedWorkerIdentity = {
        executionId: hint.execution_id,
        ownerUserId: hint.owner_user_id,
        enqueueAttemptId: hint.enqueue_attempt_id,
        enqueueOwnerToken: hint.enqueue_owner_token,
        rateLimitAction: hint.rate_limit_action,
        reservationToken: hint.reservation_token,
        idempotencyKeyId: hint.idempotency_key_id,
        idempotencyKey: hint.idempotency_key,
        idempotencyGeneration: hint.idempotency_generation,
        idempotencyGenerationId: hint.idempotency_generation_id,
        lifecycleGeneration: hint.lifecycle_generation ?? '1',
        reservation: {
          action: hint.rate_limit_action,
          userId: hint.owner_user_id,
          token: hint.reservation_token,
          hourWindowId: day + date.slice(11, 13),
          dayWindowId: day,
        },
      };
      const records = await this.lockDispatchRecords(manager, identity);
      if (!records) return null;
      const lifecycle = await this.lockReconciliationLifecycle(
        manager,
        identity,
      );
      if (lifecycle === undefined) return null;

      const leased = await this.mutate(
        manager,
        `UPDATE execution_enqueue_dispatches
         SET reconcile_token = $2, reconcile_version = reconcile_version + 1,
             reconcile_until = statement_timestamp() + $3::integer * interval '1 millisecond',
             reconcile_after = statement_timestamp() + $3::integer * interval '1 millisecond'
         WHERE enqueue_attempt_id = $1 AND reconcile_after <= statement_timestamp()
           AND (reconcile_until IS NULL OR reconcile_until <= statement_timestamp())
         RETURNING reconcile_version, statement_timestamp() AS acquired_at`,
        [attemptId, token, leaseMs],
      );
      if (leased.affected === 0) return null;
      if (leased.affected !== 1 || leased.records.length !== 1)
        throw new Error('Reconciliation lease was fenced.');
      return {
        identity,
        token,
        version: leased.records[0].reconcile_version,
        dispatch: records.dispatch.state,
        attempt: records.attempt.state,
        cleanup: records.dispatch.cleanup_outcome,
        lifecycle,
        now: leased.records[0].acquired_at,
      };
    });
  }

  async reconcileCloseBeforeDispatch(
    lease: ReconciliationLease,
  ): Promise<boolean> {
    return this.withReconciliation(lease, async (manager, records) => {
      const { lifecycle, dispatch, attempt, generation } = records;
      if (
        dispatch.state !== 'PREPARING' ||
        attempt.state !== ExecutionEnqueueAttemptState.OPEN ||
        (generation &&
          generation.state !== ExecutionIdempotencyGenerationState.RESERVING) ||
        (lifecycle &&
          (lifecycle.state !== ExecutionLifecycleState.PENDING_ENQUEUE ||
            !this.canRecoverProvider(lifecycle))) ||
        (lifecycle &&
          lifecycle.provider_phase !== ExecutionProviderPhase.NOT_SUBMITTED)
      )
        return false;

      const staged = await this.mutate(
        manager,
        `UPDATE execution_enqueue_dispatches SET state = 'PRE_ENQUEUE_FAILED'
         WHERE enqueue_attempt_id = $1 AND state = 'PREPARING'
           AND reservation_started_at <= statement_timestamp() - interval '30 seconds'`,
        [lease.identity.enqueueAttemptId],
      );
      if (staged.affected === 0) return false;
      if (staged.affected !== 1)
        throw new Error('Reconciliation dispatch closure was fenced.');
      const closed = await this.mutate(
        manager,
        `UPDATE execution_enqueue_attempts SET state = 'CLOSED', closed_at = statement_timestamp()
         WHERE enqueue_attempt_id = $1 AND state = 'OPEN'`,
        [lease.identity.enqueueAttemptId],
      );
      if (closed.affected !== 1)
        throw new Error('Reconciliation attempt closure was fenced.');
      return true;
    });
  }

  async reconcileRecordCleanup(
    lease: ReconciliationLease,
    outcome: 'CANCELED' | 'ROLLED_BACK',
  ): Promise<boolean> {
    return this.withReconciliation(lease, async (manager, records) => {
      if (
        records.attempt.state !== ExecutionEnqueueAttemptState.CLOSED ||
        !this.validTimestamp(records.attempt.closed_at) ||
        !['RESERVATION_UNKNOWN', 'PRE_ENQUEUE_FAILED'].includes(
          records.dispatch.state,
        )
      )
        return false;

      const updated = await this.mutate(
        manager,
        `UPDATE execution_enqueue_dispatches SET cleanup_outcome = $2
         WHERE enqueue_attempt_id = $1 AND (cleanup_outcome IS NULL OR cleanup_outcome = $2)`,
        [lease.identity.enqueueAttemptId, outcome],
      );
      return this.checkedWorkerMutation(updated.affected);
    });
  }

  async reconcileAcceptance(lease: ReconciliationLease): Promise<boolean> {
    return this.withReconciliation(lease, async (manager, records) => {
      if (
        records.attempt.state !== ExecutionEnqueueAttemptState.OPEN ||
        records.dispatch.state !== 'DISPATCHING' ||
        records.lifecycle?.state !== ExecutionLifecycleState.PENDING_ENQUEUE ||
        records.lifecycle.provider_phase !==
          ExecutionProviderPhase.NOT_SUBMITTED ||
        !this.canRecoverProvider(records.lifecycle) ||
        (records.generation &&
          records.generation.state !==
            ExecutionIdempotencyGenerationState.RESERVING)
      )
        return false;
      await this.commitDispatchAcceptance(manager, lease.identity);
      return true;
    });
  }

  async reconcileWorkerClaim(
    lease: ReconciliationLease,
    step: 'fence' | 'authorize',
    staleMs: number,
  ): Promise<boolean> {
    return this.withReconciliation(lease, async (manager, records) => {
      const row = records.lifecycle;
      const observed = lease.lifecycle;
      if (
        !row ||
        !observed ||
        records.attempt.state !== ExecutionEnqueueAttemptState.OPEN ||
        records.dispatch.state !== 'ENQUEUED' ||
        (records.generation &&
          records.generation.state !==
            ExecutionIdempotencyGenerationState.ACTIVE) ||
        !row.worker_claim_token ||
        !this.canRecoverProvider(row) ||
        row.worker_claim_token !== observed.worker_claim_token ||
        row.worker_claim_version !== observed.worker_claim_version ||
        row.provider_phase !== observed.provider_phase
      )
        return false;

      const oldState =
        step === 'fence'
          ? ExecutionLifecycleState.CLAIMED
          : ExecutionLifecycleState.RECLAIMING;
      const newState =
        step === 'fence'
          ? ExecutionLifecycleState.RECLAIMING
          : ExecutionLifecycleState.ENQUEUED;
      if (
        row.state !== oldState ||
        (step === 'authorize' &&
          records.dispatch.recovery_claim_version !== row.worker_claim_version)
      )
        return false;
      const moved = await this.mutate(
        manager,
        `UPDATE execution_lifecycles SET state = $2, updated_at = statement_timestamp()
         WHERE execution_id = $1 AND state = $3 AND worker_claim_token = $4
           AND worker_claim_version = $5 AND provider_phase = $6
           AND ($3 <> 'CLAIMED' OR GREATEST(worker_heartbeat_at, updated_at)
             <= statement_timestamp() - $7::integer * interval '1 millisecond')`,
        [
          lease.identity.executionId,
          newState,
          oldState,
          row.worker_claim_token,
          row.worker_claim_version,
          row.provider_phase,
          staleMs,
        ],
      );
      if (!this.checkedWorkerMutation(moved.affected)) return false;
      const checkpoint = await this.mutate(
        manager,
        `UPDATE execution_enqueue_dispatches SET recovery_claim_version = $2
         WHERE enqueue_attempt_id = $1`,
        [
          lease.identity.enqueueAttemptId,
          step === 'fence' ? row.worker_claim_version : null,
        ],
      );
      if (checkpoint.affected !== 1)
        throw new Error('Reconciliation recovery checkpoint was fenced.');
      return true;
    });
  }

  private canRecoverProvider(row: ExecutionLifecycle): boolean {
    if (row.provider_phase === ExecutionProviderPhase.NOT_SUBMITTED) {
      return (
        row.submission_attempt_id === null &&
        row.submission_owner_claim_version === null &&
        row.submission_started_at === null &&
        row.provider_submission_reference === null
      );
    }
    return (
      row.provider_phase === ExecutionProviderPhase.SUBMITTED &&
      isProviderReference(row.provider_submission_reference) &&
      isProviderReference(row.submission_attempt_id) &&
      row.submission_owner_claim_version !== null &&
      this.validTimestamp(row.submission_started_at)
    );
  }

  async finishReconciliation(
    lease: ReconciliationLease,
    outcome: ReconciliationOutcome,
    schedule: ReconciliationSchedule,
  ): Promise<boolean> {
    return this.withReconciliation(lease, async (manager, records) => {
      // Eligibility reporting reuses the exact Stage 2.5 finalized evidence.
      if (
        (outcome === 'RETENTION_ELIGIBLE' || schedule.kind === 'retention') &&
        (!records.lifecycle ||
          this.assessTerminal({ ...records, lifecycle: records.lifecycle })
            .status !== 'ALREADY_FINALIZED')
      ) {
        return false;
      }
      if (outcome === 'RETENTION_ELIGIBLE') {
        const [expired] = await manager.query(
          'SELECT $1::timestamptz <= statement_timestamp() AS expired',
          [records.lifecycle?.retention_expires_at],
        );
        if (!expired.expired) return false;
      }
      const updated = await this.mutate(
        manager,
        `UPDATE execution_enqueue_dispatches
         SET reconcile_token = NULL, reconcile_until = NULL, reconcile_outcome = $4,
             reconcile_failures = CASE WHEN $5 = 'backoff' THEN LEAST(reconcile_failures + 1, 8) ELSE 0 END,
             reconcile_after = CASE $5
               WHEN 'stop' THEN NULL
               WHEN 'retention' THEN $6::timestamptz
               WHEN 'watch' THEN statement_timestamp() + interval '15 seconds'
               ELSE statement_timestamp() + LEAST(300, 5 * (1 << LEAST(reconcile_failures, 6))) * interval '1 second'
             END
         WHERE enqueue_attempt_id = $1 AND reconcile_token = $2 AND reconcile_version = $3`,
        [
          lease.identity.enqueueAttemptId,
          lease.token,
          lease.version,
          outcome,
          schedule.kind,
          schedule.kind === 'retention'
            ? records.lifecycle?.retention_expires_at
            : null,
        ],
      );
      return this.checkedWorkerMutation(updated.affected);
    });
  }

  private withReconciliation(
    lease: ReconciliationLease,
    operation: (
      manager: EntityManager,
      records: Omit<ProtectedRecords, 'lifecycle'> & {
        lifecycle: ExecutionLifecycle | null;
      },
    ) => Promise<boolean>,
  ): Promise<boolean> {
    return this.reconciliationTransaction(async (manager) => {
      const records = await this.lockDispatchRecords(manager, lease.identity);
      if (
        !records ||
        records.dispatch.reconcile_token !== lease.token ||
        records.dispatch.reconcile_version !== lease.version
      )
        return false;
      const lifecycle = await this.lockReconciliationLifecycle(
        manager,
        lease.identity,
      );
      if (lifecycle === undefined) return false;
      const [current] = await manager.query(
        'SELECT $1::timestamptz > clock_timestamp() AS owned',
        [records.dispatch.reconcile_until],
      );
      if (!current.owned) return false;
      return operation(manager, { ...records, lifecycle });
    });
  }

  private reconciliationTransaction<T>(
    operation: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query("SET LOCAL lock_timeout = '2s'");
      await manager.query("SET LOCAL statement_timeout = '4s'");
      return operation(manager);
    });
  }

  async readTerminalFinalization(
    input: ProtectedWorkerIdentity,
  ): Promise<TerminalRead> {
    return this.dataSource.transaction(async (manager) =>
      this.assessTerminal(await this.lockProtectedRecords(manager, input)),
    );
  }

  private assessTerminal(records: ProtectedRecords | null):
    | Extract<TerminalRead, { status: 'READY' }>
    | (Extract<TerminalRead, { status: 'ALREADY_FINALIZED' }> & {
        fingerprint: string;
      })
    | { status: 'NOT_ELIGIBLE' | 'FENCED' } {
    if (!records || records.dispatch.state !== 'ENQUEUED')
      return { status: 'FENCED' };
    const {
      lifecycle: row,
      generation,
      attempt,
      reservation,
      dispatch,
    } = records;
    const released = row.state === ExecutionLifecycleState.RELEASED;
    if (
      (!released && row.state !== ExecutionLifecycleState.TERMINAL_PENDING) ||
      row.provider_phase !== ExecutionProviderPhase.TERMINAL_CONFIRMED
    )
      return { status: 'NOT_ELIGIBLE' };

    if (
      !isProviderReference(row.provider_submission_reference) ||
      !isProviderReference(row.submission_attempt_id) ||
      typeof row.submission_owner_claim_version !== 'string' ||
      !/^[1-9][0-9]*$/.test(row.submission_owner_claim_version) ||
      typeof row.worker_claim_version !== 'string' ||
      !/^[1-9][0-9]*$/.test(row.worker_claim_version) ||
      BigInt(row.submission_owner_claim_version) >
        BigInt(row.worker_claim_version) ||
      !row.worker_claim_token ||
      !this.validTimestamp(row.submission_started_at)
    )
      return { status: 'NOT_ELIGIBLE' };

    const result = {
      status: row.result_status,
      stdout: row.stdout,
      stderr: row.stderr,
      compilationOutput: row.compilation_output,
      executionTimeMs: row.execution_time_ms,
      memoryKb: row.memory_kb,
    } as ConfirmedExecutionResult;
    try {
      assertConfirmedResult(result);
    } catch {
      return { status: 'NOT_ELIGIBLE' };
    }

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          row.execution_id,
          row.enqueue_attempt_id,
          row.enqueue_owner_token,
          row.lifecycle_generation,
          row.idempotency_key_id,
          row.idempotency_key,
          row.idempotency_generation,
          row.idempotency_generation_id,
          reservation,
          result,
          row.provider_submission_reference,
          row.submission_attempt_id,
          row.submission_owner_claim_version,
          row.submission_started_at,
          row.worker_claim_version,
          row.worker_claim_token,
          dispatch.reservation_started_at,
        ]),
      )
      .digest('hex');

    if (released) {
      if (
        attempt.state !== ExecutionEnqueueAttemptState.CLOSED ||
        row.release_reason !== 'CONFIRMED_RESULT' ||
        !this.validTimestamp(row.released_at) ||
        !this.validTimestamp(row.retention_expires_at) ||
        !this.validTimestamp(attempt.closed_at) ||
        attempt.closed_at.getTime() !== row.released_at.getTime() ||
        row.retention_expires_at.getTime() !==
          row.released_at.getTime() + 7 * 86400000 ||
        (generation &&
          (generation.state !== ExecutionIdempotencyGenerationState.TERMINAL ||
            !this.validTimestamp(generation.terminal_at) ||
            !this.validTimestamp(generation.retention_expires_at) ||
            generation.finalization_reason !== 'CONFIRMED_RESULT' ||
            generation.terminal_at.getTime() !== row.released_at.getTime() ||
            generation.retention_expires_at.getTime() !==
              row.retention_expires_at.getTime()))
      ) {
        return { status: 'FENCED' };
      }
      return { status: 'ALREADY_FINALIZED', result, fingerprint };
    }

    if (
      attempt.state !== ExecutionEnqueueAttemptState.OPEN ||
      attempt.closed_at !== null ||
      (generation &&
        generation.state !== ExecutionIdempotencyGenerationState.ACTIVE) ||
      row.released_at !== null ||
      row.release_reason !== null ||
      row.retention_expires_at !== null
    ) {
      return { status: 'FENCED' };
    }
    return { status: 'READY', evidence: { result, reservation, fingerprint } };
  }

  // Only the internal release orchestrator can attest these conclusive outcomes.
  async commitTerminalFinalization(
    input: ProtectedWorkerIdentity,
    fingerprint: string,
    release: 'RELEASED' | 'ALREADY_RELEASED',
  ): Promise<'FINALIZED' | 'ALREADY_FINALIZED' | 'FENCED' | 'NOT_ELIGIBLE'> {
    if (release !== 'RELEASED' && release !== 'ALREADY_RELEASED')
      return 'NOT_ELIGIBLE';
    return this.dataSource.transaction(async (manager) => {
      const terminal = this.assessTerminal(
        await this.lockProtectedRecords(manager, input),
      );
      if (terminal.status === 'ALREADY_FINALIZED') {
        return terminal.fingerprint === fingerprint
          ? 'ALREADY_FINALIZED'
          : 'FENCED';
      }
      if (terminal.status !== 'READY') return terminal.status;
      if (terminal.evidence.fingerprint !== fingerprint) return 'FENCED';

      const lifecycle = await this.mutate(
        manager,
        `UPDATE execution_lifecycles SET state = 'RELEASED', release_reason = 'CONFIRMED_RESULT',
           released_at = statement_timestamp(), retention_expires_at = statement_timestamp() + interval '168 hours',
           updated_at = statement_timestamp()
         WHERE execution_id = $1 AND lifecycle_generation = $2 AND enqueue_attempt_id = $3
           AND state = 'TERMINAL_PENDING' AND provider_phase = 'TERMINAL_CONFIRMED'`,
        [input.executionId, input.lifecycleGeneration, input.enqueueAttemptId],
      );
      if (lifecycle.affected !== 1)
        throw new Error('Terminal lifecycle update was fenced.');

      const closure = await this.mutate(
        manager,
        `UPDATE execution_enqueue_attempts a SET state = 'CLOSED', closed_at = l.released_at
         FROM execution_lifecycles l
         WHERE l.execution_id = $1 AND l.enqueue_attempt_id = a.enqueue_attempt_id
           AND a.enqueue_attempt_id = $2 AND a.state = 'OPEN'`,
        [input.executionId, input.enqueueAttemptId],
      );
      if (closure.affected !== 1)
        throw new Error('Terminal attempt closure was fenced.');

      if (input.idempotencyGenerationId) {
        const generation = await this.mutate(
          manager,
          `UPDATE execution_idempotency_generations g SET state = 'TERMINAL',
             terminal_at = l.released_at, retention_expires_at = l.retention_expires_at,
             finalization_reason = 'CONFIRMED_RESULT', rejection_retry_after_at = NULL
           FROM execution_lifecycles l
           WHERE l.execution_id = $1 AND l.idempotency_generation_id = g.idempotency_generation_id
             AND g.idempotency_generation_id = $2 AND g.enqueue_attempt_id = $3 AND g.state = 'ACTIVE'`,
          [
            input.executionId,
            input.idempotencyGenerationId,
            input.enqueueAttemptId,
          ],
        );
        if (generation.affected !== 1)
          throw new Error('Terminal generation update was fenced.');
      }
      return 'FINALIZED';
    });
  }

  private validTimestamp(value: Date | null): value is Date {
    return value instanceof Date && Number.isFinite(value.getTime());
  }

  async recordWorkerOwnershipBlock(
    input: ProtectedWorkerIdentity,
    expected: {
      state: ExecutionLifecycleState;
      version: string;
      token: string | null;
      phase: ExecutionProviderPhase;
    },
    reason: OwnershipBlock,
  ): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const admission = await this.lockWorkerAdmission(manager, input);
      if (admission.status !== 'ACCEPTED') return false;
      const row = admission.lifecycle;
      if (
        row.state !== expected.state ||
        row.worker_claim_version !== expected.version ||
        row.worker_claim_token !== expected.token ||
        row.provider_phase !== expected.phase
      )
        return false;
      const mutation = await this.mutate(
        manager,
        `UPDATE execution_lifecycles SET worker_block_reason = $6
         WHERE execution_id = $1 AND worker_claim_version = $2
           AND worker_claim_token IS NOT DISTINCT FROM $3 AND state = $4 AND provider_phase = $5`,
        [
          input.executionId,
          expected.version,
          expected.token,
          expected.state,
          expected.phase,
          reason,
        ],
      );
      return this.checkedWorkerMutation(mutation.affected);
    });
  }

  async heartbeatProtectedWorker(
    input: ProtectedWorkerClaim,
  ): Promise<boolean> {
    return this.withProtectedClaim(input, async (manager, lifecycle) => {
      if (lifecycle.state !== ExecutionLifecycleState.CLAIMED) return false;
      const mutation = await this.mutate(
        manager,
        `UPDATE execution_lifecycles SET worker_heartbeat_at = clock_timestamp()
         WHERE execution_id = $1 AND worker_claim_version = $2 AND worker_claim_token = $3
           AND provider_phase = $4 AND state = 'CLAIMED'`,
        [
          input.executionId,
          input.workerClaimVersion,
          input.workerClaimToken,
          lifecycle.provider_phase,
        ],
      );
      return this.checkedWorkerMutation(mutation.affected);
    });
  }

  async authorizeProviderSubmission(
    input: ProtectedWorkerClaim,
    submissionAttemptId: string,
  ): Promise<boolean> {
    if (!isProviderReference(submissionAttemptId))
      throw new Error('Invalid submission attempt identity.');
    return this.withProtectedClaim(input, async (manager, lifecycle) => {
      if (
        lifecycle.state !== ExecutionLifecycleState.CLAIMED ||
        lifecycle.provider_phase !== ExecutionProviderPhase.NOT_SUBMITTED
      )
        return false;
      const mutation = await this.mutate(
        manager,
        `UPDATE execution_lifecycles SET provider_phase = 'SUBMITTING', submission_attempt_id = $4,
           submission_owner_claim_version = $2, submission_started_at = clock_timestamp(),
           worker_block_reason = NULL, updated_at = now()
         WHERE execution_id = $1 AND worker_claim_version = $2 AND worker_claim_token = $3
           AND state = 'CLAIMED' AND provider_phase = 'NOT_SUBMITTED'
           AND submission_attempt_id IS NULL AND submission_owner_claim_version IS NULL
           AND submission_started_at IS NULL AND provider_submission_reference IS NULL
           AND worker_heartbeat_at > clock_timestamp() - interval '15 seconds'`,
        [
          input.executionId,
          input.workerClaimVersion,
          input.workerClaimToken,
          submissionAttemptId,
        ],
      );
      return this.checkedWorkerMutation(mutation.affected);
    });
  }

  async persistProviderReference(
    input: ProtectedWorkerClaim,
    submissionAttemptId: string,
    reference: string,
  ): Promise<boolean> {
    if (!isProviderReference(reference))
      throw new Error('Invalid provider submission reference.');
    return this.withProtectedClaim(input, async (manager, lifecycle) => {
      if (
        lifecycle.state !== ExecutionLifecycleState.CLAIMED ||
        lifecycle.submission_attempt_id !== submissionAttemptId ||
        lifecycle.submission_owner_claim_version !== input.workerClaimVersion
      )
        return false;
      if (lifecycle.provider_phase === ExecutionProviderPhase.SUBMITTED)
        return lifecycle.provider_submission_reference === reference;
      if (lifecycle.provider_phase !== ExecutionProviderPhase.SUBMITTING)
        return false;
      const mutation = await this.mutate(
        manager,
        `UPDATE execution_lifecycles SET provider_phase = 'SUBMITTED',
           provider_submission_reference = $5, updated_at = now()
         WHERE execution_id = $1 AND worker_claim_version = $2 AND worker_claim_token = $3
           AND state = 'CLAIMED' AND provider_phase = 'SUBMITTING'
           AND submission_attempt_id = $4 AND submission_owner_claim_version = $2
           AND provider_submission_reference IS NULL`,
        [
          input.executionId,
          input.workerClaimVersion,
          input.workerClaimToken,
          submissionAttemptId,
          reference,
        ],
      );
      return this.checkedWorkerMutation(mutation.affected);
    });
  }

  async markProviderOutcomeUnknown(
    input: ProtectedWorkerClaim,
    submissionAttemptId: string,
  ): Promise<boolean> {
    return this.withProtectedClaim(input, async (manager, lifecycle) => {
      if (
        lifecycle.state !== ExecutionLifecycleState.CLAIMED ||
        lifecycle.provider_phase !== ExecutionProviderPhase.SUBMITTING
      )
        return false;
      const mutation = await this.mutate(
        manager,
        `UPDATE execution_lifecycles SET provider_phase = 'OUTCOME_UNKNOWN', updated_at = now()
         WHERE execution_id = $1 AND worker_claim_version = $2 AND worker_claim_token = $3
           AND state = 'CLAIMED' AND provider_phase = 'SUBMITTING'
           AND submission_attempt_id = $4 AND submission_owner_claim_version = $2
           AND provider_submission_reference IS NULL`,
        [
          input.executionId,
          input.workerClaimVersion,
          input.workerClaimToken,
          submissionAttemptId,
        ],
      );
      return this.checkedWorkerMutation(mutation.affected);
    });
  }

  async persistConfirmedResult(
    input: ProtectedWorkerClaim,
    reference: string,
    result: ConfirmedExecutionResult,
  ): Promise<boolean> {
    assertConfirmedResult(result);
    if (!isProviderReference(reference))
      throw new Error('Invalid provider submission reference.');
    return this.withProtectedClaim(input, async (manager, lifecycle) => {
      if (lifecycle.provider_submission_reference !== reference) return false;
      if (
        lifecycle.state === ExecutionLifecycleState.TERMINAL_PENDING &&
        lifecycle.provider_phase === ExecutionProviderPhase.TERMINAL_CONFIRMED
      ) {
        return (
          lifecycle.result_status === result.status &&
          lifecycle.stdout === result.stdout &&
          lifecycle.stderr === result.stderr &&
          lifecycle.compilation_output === result.compilationOutput &&
          lifecycle.execution_time_ms === result.executionTimeMs &&
          lifecycle.memory_kb === result.memoryKb
        );
      }
      if (
        lifecycle.state !== ExecutionLifecycleState.CLAIMED ||
        lifecycle.provider_phase !== ExecutionProviderPhase.SUBMITTED
      )
        return false;
      const mutation = await this.mutate(
        manager,
        `UPDATE execution_lifecycles SET provider_phase = 'TERMINAL_CONFIRMED', state = 'TERMINAL_PENDING',
           result_status = $5, stdout = $6, stderr = $7, compilation_output = $8,
           execution_time_ms = $9, memory_kb = $10, updated_at = now()
         WHERE execution_id = $1 AND worker_claim_version = $2 AND worker_claim_token = $3
           AND state = 'CLAIMED' AND provider_phase = 'SUBMITTED' AND provider_submission_reference = $4`,
        [
          input.executionId,
          input.workerClaimVersion,
          input.workerClaimToken,
          reference,
          result.status,
          result.stdout,
          result.stderr,
          result.compilationOutput,
          result.executionTimeMs,
          result.memoryKb,
        ],
      );
      return this.checkedWorkerMutation(mutation.affected);
    });
  }

  private async withProtectedClaim(
    input: ProtectedWorkerClaim,
    operation: (
      manager: EntityManager,
      lifecycle: ExecutionLifecycle,
    ) => Promise<boolean>,
  ): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const admission = await this.lockWorkerAdmission(manager, input);
      if (
        admission.status !== 'ACCEPTED' ||
        admission.lifecycle.worker_claim_token !== input.workerClaimToken ||
        admission.lifecycle.worker_claim_version !== input.workerClaimVersion
      )
        return false;
      return operation(manager, admission.lifecycle);
    });
  }

  private checkedWorkerMutation(affected: number | undefined): boolean {
    if (affected === 0) return false;
    if (affected !== 1)
      throw new Error('Protected worker mutation row count was unexpected.');
    return true;
  }

  async verifyCleanup(keyId: string): Promise<CleanupVerification> {
    return this.dataSource.transaction(async (manager) => {
      const rows = await manager.query(this.cleanupVerificationSql(), [keyId]);
      return rows[0] as CleanupVerification;
    });
  }

  async cleanupKey(
    keyId: string,
    lockedCurrentGeneration: string,
    lockedCurrentGenerationId: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockKey(manager, keyId);
      const lockedGenerations = await manager.query(
        `SELECT 1 FROM execution_idempotency_generations WHERE idempotency_key_id = $1 FOR UPDATE`,
        [keyId],
      );
      await manager.query(
        `SELECT 1 FROM execution_enqueue_attempts a WHERE EXISTS (SELECT 1 FROM execution_idempotency_generations g WHERE g.idempotency_key_id = $1 AND g.enqueue_attempt_id = a.enqueue_attempt_id) FOR UPDATE`,
        [keyId],
      );
      const lockedLifecycles = await manager.query(
        `SELECT 1 FROM execution_lifecycles l WHERE EXISTS (SELECT 1 FROM execution_idempotency_generations g WHERE g.idempotency_key_id = $1 AND g.idempotency_generation_id = l.idempotency_generation_id) FOR UPDATE`,
        [keyId],
      );
      const verification = (
        await manager.query(this.cleanupVerificationSql(), [keyId])
      )[0] as CleanupVerification;
      if (
        verification.generation_count === '0' ||
        Object.entries(verification).some(
          ([key, value]) => key !== 'generation_count' && value !== '0',
        )
      ) {
        throw new Error('Cleanup eligibility verification failed.');
      }
      const pointer = await this.mutate(
        manager,
        `UPDATE execution_idempotency_keys
         SET current_generation = NULL, current_generation_id = NULL, updated_at = now()
         WHERE idempotency_key_id = $1
           AND current_generation = $2
           AND current_generation_id = $3
         RETURNING idempotency_key_id`,
        [keyId, lockedCurrentGeneration, lockedCurrentGenerationId],
      );
      if (pointer.affected !== 1)
        throw new Error('Cleanup pointer update was fenced.');
      const deletedLifecycles = await this.mutate(
        manager,
        `DELETE FROM execution_lifecycles WHERE idempotency_generation_id IN (SELECT idempotency_generation_id FROM execution_idempotency_generations WHERE idempotency_key_id = $1)`,
        [keyId],
      );
      if (deletedLifecycles.affected !== lockedLifecycles.length) {
        throw new Error('Cleanup lifecycle deletion row count was unexpected.');
      }
      const deletedGenerations = await this.mutate(
        manager,
        `DELETE FROM execution_idempotency_generations WHERE idempotency_key_id = $1`,
        [keyId],
      );
      if (deletedGenerations.affected !== lockedGenerations.length) {
        throw new Error(
          'Cleanup generation deletion row count was unexpected.',
        );
      }
      const head = await this.mutate(
        manager,
        `DELETE FROM execution_idempotency_keys WHERE idempotency_key_id = $1 AND current_generation IS NULL AND current_generation_id IS NULL RETURNING idempotency_key_id`,
        [keyId],
      );
      if (head.affected !== 1)
        throw new Error('Cleanup key-head deletion row count was unexpected.');
    });
  }

  private mutate(manager: EntityManager, sql: string, parameters: unknown[]) {
    const runner = manager.queryRunner;
    if (!runner?.isTransactionActive) {
      throw new Error('Persistence mutation requires an active transaction.');
    }
    return runner.query(sql, parameters, true);
  }

  private async finalizeRejectedGeneration(
    manager: EntityManager,
    current: ExecutionIdempotencyGeneration & {
      retry_after_expired: boolean | null;
    },
    evidence: RejectedGenerationFinalizationEvidence | undefined,
  ): Promise<boolean> {
    if (
      current.state !== ExecutionIdempotencyGenerationState.REJECTED ||
      current.retry_after_expired !== true ||
      evidence?.finalizationConclusive !== true ||
      evidence.keyId !== current.idempotency_key_id ||
      evidence.generationId !== current.idempotency_generation_id ||
      evidence.generation !== current.idempotency_generation ||
      evidence.enqueueAttemptId !== current.enqueue_attempt_id
    )
      return false;

    const attempts = await manager.query(
      `SELECT * FROM execution_enqueue_attempts WHERE enqueue_attempt_id = $1 FOR UPDATE`,
      [current.enqueue_attempt_id],
    );
    if (
      attempts.length !== 1 ||
      attempts[0].state !== ExecutionEnqueueAttemptState.CLOSED ||
      attempts[0].closed_at == null ||
      !this.matchesIdentity(attempts[0], {
        enqueueAttemptId: current.enqueue_attempt_id,
        ownerUserId: current.owner_user_id,
        rateLimitAction: current.rate_limit_action,
        reservationToken: current.reservation_token,
        enqueueOwnerToken: current.enqueue_owner_token,
        idempotencyKeyId: current.idempotency_key_id,
        idempotencyKey: current.idempotency_key,
        idempotencyGeneration: current.idempotency_generation,
      })
    )
      return false;

    const blockedLifecycles = await manager.query(
      `SELECT execution_id FROM execution_lifecycles
       WHERE (enqueue_attempt_id = $1 OR idempotency_generation_id = $2)
         AND (state <> 'RELEASED' OR provider_phase NOT IN ('NOT_SUBMITTED', 'TERMINAL_CONFIRMED'))
       FOR UPDATE`,
      [current.enqueue_attempt_id, current.idempotency_generation_id],
    );
    if (blockedLifecycles.length !== 0) return false;

    const abandoned = await this.mutate(
      manager,
      `UPDATE execution_idempotency_generations
       SET state = 'ABANDONED', rejection_retry_after_at = NULL,
           terminal_at = now(), retention_expires_at = now() + interval '7 days',
           finalization_reason = 'ABANDONED_BEFORE_ACCEPTANCE'
       WHERE idempotency_generation_id = $1 AND state = 'REJECTED'
         AND request_fingerprint = $2 AND rejection_retry_after_at <= statement_timestamp()
       RETURNING idempotency_generation_id`,
      [current.idempotency_generation_id, current.request_fingerprint],
    );
    if (abandoned.affected !== 1)
      throw new Error('Rejected generation advancement was fenced.');
    return true;
  }

  private async insertAttempt(
    manager: EntityManager,
    input: CreateAttemptInput,
  ): Promise<ExecutionEnqueueAttempt> {
    const inserted = await this.mutate(
      manager,
      `INSERT INTO execution_enqueue_attempts
        (enqueue_attempt_id, owner_user_id, rate_limit_action, reservation_token,
         enqueue_owner_token, idempotency_key_id, idempotency_key, idempotency_generation, state)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'OPEN') RETURNING *`,
      [
        input.enqueueAttemptId,
        input.ownerUserId,
        input.rateLimitAction,
        input.reservationToken,
        input.enqueueOwnerToken,
        input.idempotencyKeyId,
        input.idempotencyKey,
        input.idempotencyGeneration,
      ],
    );
    const record = inserted.records[0];
    if (
      inserted.affected !== 1 ||
      inserted.records.length !== 1 ||
      !record ||
      !this.matchesIdentity(record, input) ||
      record.state !== ExecutionEnqueueAttemptState.OPEN ||
      record.closed_at !== null
    ) {
      throw new Error('Attempt insertion did not return the expected record.');
    }
    if (input.dispatch) {
      const journal = await this.mutate(
        manager,
        `INSERT INTO execution_enqueue_dispatches
           (enqueue_attempt_id, execution_id, reservation_started_at)
         VALUES ($1, $2, $3)`,
        [
          input.enqueueAttemptId,
          input.dispatch.executionId,
          input.dispatch.reservationStartedAt,
        ],
      );
      if (journal.affected !== 1)
        throw new Error('Dispatch insertion was fenced.');
    }
    return manager.create(ExecutionEnqueueAttempt, record);
  }

  private async lockKey(manager: EntityManager, keyId: string): Promise<void> {
    const rows = await manager.query(
      `SELECT 1 FROM execution_idempotency_keys WHERE idempotency_key_id = $1 FOR UPDATE`,
      [keyId],
    );
    if (rows.length !== 1)
      throw new Error('Idempotency key head was not found.');
  }

  private async lockKeyByOwnerAndValue(
    manager: EntityManager,
    ownerUserId: string,
    idempotencyKey: string,
  ): Promise<ExecutionIdempotencyKey | null> {
    const rows = await manager.query(
      `SELECT * FROM execution_idempotency_keys WHERE owner_user_id = $1 AND idempotency_key = $2 FOR UPDATE`,
      [ownerUserId, idempotencyKey],
    );
    return rows[0] ?? null;
  }

  private async lockAttempt(
    manager: EntityManager,
    attemptId: string,
  ): Promise<void> {
    const rows = await manager.query(
      `SELECT 1 FROM execution_enqueue_attempts WHERE enqueue_attempt_id = $1 FOR UPDATE`,
      [attemptId],
    );
    if (rows.length !== 1) throw new Error('Enqueue attempt was not found.');
  }

  private matchesIdentity(
    record: Record<string, unknown>,
    input: ExecutionAttemptIdentity,
  ): boolean {
    return (
      record.enqueue_attempt_id === input.enqueueAttemptId &&
      record.owner_user_id === input.ownerUserId &&
      record.rate_limit_action === input.rateLimitAction &&
      record.reservation_token === input.reservationToken &&
      record.enqueue_owner_token === input.enqueueOwnerToken &&
      this.nullableEqual(record.idempotency_key_id, input.idempotencyKeyId) &&
      this.nullableEqual(record.idempotency_key, input.idempotencyKey) &&
      this.nullableEqual(
        record.idempotency_generation,
        input.idempotencyGeneration,
      )
    );
  }

  private nullableEqual(actual: unknown, expected: unknown): boolean {
    return (
      (actual == null && expected == null) ||
      String(actual) === String(expected)
    );
  }

  private cleanupVerificationSql(): string {
    return `
      SELECT
        COUNT(*)::text AS generation_count,
        COUNT(*) FILTER (WHERE g.state NOT IN ('TERMINAL', 'ABANDONED') OR g.retention_expires_at IS NULL OR g.retention_expires_at > now())::text AS invalid_generation_count,
        COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM execution_enqueue_attempts a WHERE a.enqueue_attempt_id = g.enqueue_attempt_id AND a.state = 'CLOSED'))::text AS invalid_attempt_count,
        COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM execution_lifecycles l WHERE l.idempotency_generation_id = g.idempotency_generation_id AND (l.state <> 'RELEASED' OR l.retention_expires_at IS NULL OR l.retention_expires_at > now())))::text AS invalid_lifecycle_count,
        COUNT(*) FILTER (WHERE g.state = 'TERMINAL' AND NOT EXISTS (SELECT 1 FROM execution_lifecycles l WHERE l.idempotency_generation_id = g.idempotency_generation_id AND l.state = 'RELEASED' AND l.retention_expires_at IS NOT NULL AND l.retention_expires_at <= now()))::text AS missing_terminal_lifecycle_count
      FROM execution_idempotency_generations g
      WHERE g.idempotency_key_id = $1`;
  }
}
