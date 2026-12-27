import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { LanguagesService } from '../../problem-catalog/languages.service.js';
import { ExecutionValidationError } from './execution-request.js';
import type { ExecutionResult } from './execution-result.js';
import {
  ExecutionQueueService,
  type ExecutionQueueSnapshot,
} from './execution.queue.js';
import { RunCodeDto } from './dto/run-code.dto.js';
import { ExecutionEnqueueService } from './execution-enqueue.service.js';
import { ExecutionLifecyclePersistenceService } from './execution-lifecycle.persistence.js';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';

export interface ExecutionStartResponse {
  executionId: string;
  state: 'QUEUED';
}

export interface ExecutionResponse {
  executionId: string;
  state: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  result?: {
    status: ExecutionResult['status'];
    stdout: string;
    stderr: string;
    compilationOutput: string;
    executionTimeMs: number | null;
    memoryKb: number | null;
  };
  error?: {
    message: string;
  };
}

@Injectable()
export class ExecutionService {
  private readonly logger = new Logger(ExecutionService.name);

  constructor(
    private readonly languagesService: LanguagesService,
    private readonly executionQueueService: ExecutionQueueService,
    private readonly configService: ConfigService,
    private readonly protectedEnqueue: ExecutionEnqueueService,
    private readonly persistence: ExecutionLifecyclePersistenceService,
    @Optional() private readonly activation?: ExecutionActivationPolicy,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  async start(
    dto: RunCodeDto,
    ownerUserId: string,
    idempotencyKey?: string,
  ): Promise<ExecutionStartResponse> {
    const language = await this.languagesService.findEnabledById(
      dto.languageId,
    );

    if (!language) {
      throw new NotFoundException('Enabled language not found.');
    }

    const protectionEnabled = this.protectionEnabled();
    const request = this.executionQueueService.createRequest({
      languageId: language.id,
      sourceCode: dto.sourceCode,
      stdin: protectionEnabled && dto.stdin === undefined ? '' : dto.stdin,
    });

    if (protectionEnabled) {
      return this.protectedEnqueue.start(request, ownerUserId, idempotencyKey);
    }

    try {
      const { executionId } = await this.executionQueueService.enqueue(
        request,
        ownerUserId,
      );

      return { executionId, state: 'QUEUED' };
    } catch (error) {
      if (error instanceof ExecutionValidationError) {
        throw new BadRequestException(error.message);
      }

      this.logger.error('Execution could not be added to the queue.');
      throw new ServiceUnavailableException(
        'Execution could not be queued. Please try again.',
      );
    }
  }

  async get(
    executionId: string,
    ownerUserId: string,
  ): Promise<ExecutionResponse> {
    let snapshot: ExecutionQueueSnapshot | null;

    try {
      if (this.protectionEnabled()) {
        const durable = await this.persistence.readDurableExecutionStatus(
          executionId,
          ownerUserId,
        );
        if (durable.kind === 'HIDDEN') snapshot = null;
        else if (durable.kind === 'FOUND') {
          snapshot = {
            executionId,
            state: durable.state,
            ...('result' in durable ? { result: durable.result } : {}),
          };
        } else
          snapshot = await this.executionQueueService.getForUser(
            executionId,
            ownerUserId,
          );
      } else
        snapshot = await this.executionQueueService.getForUser(
          executionId,
          ownerUserId,
        );
    } catch {
      this.logger.error('Execution status could not be retrieved.');
      throw new ServiceUnavailableException(
        'Execution status is temporarily unavailable. Please try again.',
      );
    }

    if (!snapshot) {
      throw new NotFoundException('Execution not found.');
    }

    return this.toResponse(snapshot);
  }

  private protectionEnabled(): boolean {
    if (this.runtime) return true;
    if (this.activation?.isProtected) return true;
    if (
      this.configService.get('NODE_ENV') !== 'test' ||
      process.env.NODE_ENV !== 'test'
    )
      throw new ServiceUnavailableException(
        'Protected Run Code authorization is unavailable.',
      );
    return (
      this.configService.get<string>('NODE_ENV') === 'test' &&
      this.configService.get<boolean>(
        'EXECUTION_PROTECTED_ENQUEUE_ENABLED',
        false,
      ) === true
    );
  }

  private toResponse(snapshot: ExecutionQueueSnapshot): ExecutionResponse {
    if (snapshot.state === 'FAILED') {
      return {
        executionId: snapshot.executionId,
        state: snapshot.state,
        error: {
          message: 'Execution could not be completed. Please try again.',
        },
      };
    }

    if (!snapshot.result) {
      return {
        executionId: snapshot.executionId,
        state: snapshot.state,
      };
    }

    return {
      executionId: snapshot.executionId,
      state: snapshot.state,
      result: {
        status: snapshot.result.status,
        stdout: snapshot.result.stdout,
        stderr: snapshot.result.stderr,
        compilationOutput: snapshot.result.compilationOutput,
        executionTimeMs: snapshot.result.executionTimeMs,
        memoryKb: snapshot.result.memoryKb,
      },
    };
  }
}
