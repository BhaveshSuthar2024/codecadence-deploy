import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';

import { RateLimitService } from '../../common/rate-limiting/rate-limit.service.js';
import type { RateLimitReservation } from '../../common/rate-limiting/rate-limit.types.js';
import {
  ExecutionLifecyclePersistenceService,
  type ProtectedWorkerIdentity,
  type TerminalRead,
} from './execution-lifecycle.persistence.js';
import type { ConfirmedExecutionResult } from './execution-result.js';

const releaseWaitMs = 5000;

type PendingStatus =
  | 'NOT_ELIGIBLE'
  | 'FENCED'
  | 'REDIS_UNAVAILABLE'
  | 'RESERVATION_MISSING'
  | 'RESERVATION_NOT_OWNED'
  | 'UNEXPECTED_ROLLBACK'
  | 'POSTGRES_UNAVAILABLE';

export type TerminalFinalizationOutcome =
  | {
      status: 'FINALIZED' | 'ALREADY_FINALIZED';
      result: ConfirmedExecutionResult;
    }
  | { status: PendingStatus; result?: ConfirmedExecutionResult };

@Injectable()
export class ExecutionTerminalService {
  private readonly logger = new Logger(ExecutionTerminalService.name);

  constructor(
    private readonly persistence: ExecutionLifecyclePersistenceService,
    private readonly rateLimit: RateLimitService,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
    @Optional() private readonly activation?: ExecutionActivationPolicy,
  ) {}

  async finalize(
    input: ProtectedWorkerIdentity,
  ): Promise<TerminalFinalizationOutcome> {
    assertRuntimePermission(
      this.runtime,
      this.runtime?.snapshot.role === 'RUN_WORKER'
        ? 'RUN_PROCESS'
        : 'RUN_RECOVER',
      undefined,
      this.activation,
    );
    let terminal: TerminalRead;
    try {
      terminal = await this.persistence.readTerminalFinalization(input);
    } catch {
      return this.pending('POSTGRES_UNAVAILABLE');
    }
    if (terminal.status === 'ALREADY_FINALIZED') {
      return { status: 'ALREADY_FINALIZED', result: terminal.result };
    }
    if (terminal.status !== 'READY') return this.pending(terminal.status);
    const { evidence } = terminal;

    let release: unknown;
    try {
      release = await this.waitForRelease(evidence.reservation);
    } catch {
      return this.pending('REDIS_UNAVAILABLE', evidence.result);
    }
    switch (release) {
      case 'ALREADY_ROLLED_BACK':
        return this.pending('UNEXPECTED_ROLLBACK', evidence.result);
      case 'NOT_OWNER':
        return this.pending('RESERVATION_NOT_OWNED', evidence.result);
      case 'NOT_FOUND':
        return this.pending('RESERVATION_MISSING', evidence.result);
      case 'UNAVAILABLE':
        return this.pending('REDIS_UNAVAILABLE', evidence.result);
      case 'RELEASED':
      case 'ALREADY_RELEASED':
        break;
      default:
        return this.pending('REDIS_UNAVAILABLE', evidence.result);
    }

    try {
      const status = await this.persistence.commitTerminalFinalization(
        input,
        evidence.fingerprint,
        release,
      );
      if (status === 'FINALIZED' || status === 'ALREADY_FINALIZED') {
        return { status, result: evidence.result };
      }
      return this.pending(status, evidence.result);
    } catch {
      return this.pending('POSTGRES_UNAVAILABLE', evidence.result);
    }
  }

  private async waitForRelease(
    reservation: RateLimitReservation,
  ): Promise<unknown> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.rateLimit.release(reservation),
        new Promise<'UNAVAILABLE'>((resolve) => {
          timer = setTimeout(() => resolve('UNAVAILABLE'), releaseWaitMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private pending(
    status: PendingStatus,
    result?: ConfirmedExecutionResult,
  ): TerminalFinalizationOutcome {
    this.logger.warn(`Terminal finalization deferred: ${status}.`);
    return result ? { status, result } : { status };
  }
}
