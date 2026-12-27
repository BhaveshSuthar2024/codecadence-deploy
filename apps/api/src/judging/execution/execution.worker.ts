import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  OnApplicationShutdown,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { DelayedError, UnrecoverableError, Worker, type Job } from 'bullmq';

import {
  EXECUTION_PROVIDER,
  type ExecutionProvider,
} from './execution-provider.js';
import { ExecutionValidationError } from './execution-request.js';
import { ExecutionInfrastructureError } from './execution-result.js';
import {
  createExecutionRedisConnection,
  assertExecutionJobPayload,
  isProtectedExecutionJob,
  type ExecutionJobResult,
  EXECUTION_QUEUE_NAME,
  PROTECTED_EXECUTION_JOB,
  type ExecutionJobPayload,
} from './execution.queue.js';

import { ProtectedExecutionWorker } from './protected-execution.worker.js';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';
import type { EnvironmentVariables } from '../../config/env.validation.js';
import { BOOTSTRAP_ENVIRONMENT } from '../../config/runtime-bootstrap.configuration.js';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';
import { assertRuntimeProvider } from '../../config/runtime-provider.authorization.js';
import type { RuntimeRedisClient } from '../../config/runtime-resource.verifier.js';
import { verifyProtectedRuntimeResources } from '../../config/execution-integration-preflight.js';

@Injectable()
export class ExecutionWorker implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(ExecutionWorker.name);
  private worker:
    Worker<ExecutionJobPayload, ExecutionJobResult, string> | undefined;

  constructor(
    @Inject(EXECUTION_PROVIDER)
    private readonly executionProvider: ExecutionProvider,
    private readonly configService: ConfigService,
    private readonly protectedWorker: ProtectedExecutionWorker,
    @Optional() private readonly activation?: ExecutionActivationPolicy,
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
    @Optional()
    @Inject(BOOTSTRAP_ENVIRONMENT)
    private readonly environment?: EnvironmentVariables,
  ) {}

  async onModuleInit(): Promise<void> {
    if (
      this.runtime &&
      !this.runtime.snapshot.permissions.includes('RUN_PROCESS')
    )
      return;
    this.activation?.assertRuntimeAuthorized();
    if (this.activation?.isIntegration) {
      if (!this.dataSource)
        throw new Error(
          'Protected integration runtime database is unavailable.',
        );
      if (!this.environment)
        throw new Error('Validated startup configuration is unavailable.');
      await verifyProtectedRuntimeResources(this.dataSource, this.environment);
    }
    if (this.runtime)
      assertRuntimeProvider(this.runtime, this.executionProvider, 'RUN');
    else {
      if (
        !this.activation?.isIntegration &&
        this.configService.get('NODE_ENV') !== 'test'
      )
        throw new Error('Execution worker authorization is unavailable.');
      await this.executionProvider.verifyConfiguration();
    }

    this.worker = new Worker<ExecutionJobPayload, ExecutionJobResult, string>(
      EXECUTION_QUEUE_NAME,
      (job, token) => this.processJob(job, token),
      {
        connection: createExecutionRedisConnection(this.configService),
        concurrency: this.configService.getOrThrow<number>(
          'EXECUTION_QUEUE_CONCURRENCY',
        ),
        maxStalledCount: 1,
        ...(this.runtime ? { autorun: false } : {}),
      },
    );

    this.worker.on('failed', (job, error) => {
      this.logger.error(
        `Execution ${job?.data.executionId ?? 'unknown'} failed: ${error.message}`,
      );
    });

    this.worker.on('error', (error) => {
      this.runtime?.revokeRedis();
      this.logger.error(
        `Execution worker infrastructure error: ${error.message}`,
      );
    });
    if (this.runtime) {
      const worker = this.worker;
      this.runtime.registerRedis(
        'run-worker',
        async () => (await worker.client) as unknown as RuntimeRedisClient,
      );
      this.runtime.registerRedis(
        'run-worker-blocking',
        async () =>
          await (
            worker as unknown as {
              blockingConnection: { client: Promise<RuntimeRedisClient> };
            }
          ).blockingConnection.client,
      );
      await this.runtime.startWhenAuthorized(
        'RUN_PROCESS',
        async () => {
          await this.executionProvider.verifyConfiguration();
          this.runtime!.assert('RUN_PROCESS');
          if (worker.isPaused()) await worker.resume();
          if (!worker.isRunning())
            void worker.run().catch(() => this.runtime?.revokeRedis());
        },
        () => worker.pause(true),
      );
    }
  }

  async processJob(
    job: Job<ExecutionJobPayload, ExecutionJobResult, string>,
    token?: string,
  ): Promise<ExecutionJobResult> {
    if (
      !this.runtime &&
      !this.activation?.isIntegration &&
      (this.configService.get('NODE_ENV') !== 'test' ||
        process.env.NODE_ENV !== 'test')
    )
      throw new UnrecoverableError(
        'Execution worker authorization is unavailable.',
      );
    if (this.runtime) {
      assertRuntimePermission(this.runtime, 'RUN_PROCESS', this.dataSource);
      if (
        job.name !== PROTECTED_EXECUTION_JOB ||
        !job.data ||
        !isProtectedExecutionJob(job.data)
      )
        throw new UnrecoverableError(
          'Legacy execution jobs are forbidden in protected workers.',
        );
    } else if (
      (this.activation?.isProtected ||
        this.configService.get('EXECUTION_PROTECTED_ENQUEUE_ENABLED', false) ===
          true) &&
      (job.name !== PROTECTED_EXECUTION_JOB ||
        !job.data ||
        !isProtectedExecutionJob(job.data))
    )
      throw new UnrecoverableError(
        'Legacy execution jobs are forbidden in protected workers.',
      );
    try {
      assertExecutionJobPayload(job.data);
    } catch (error) {
      if (error instanceof ExecutionValidationError)
        throw new UnrecoverableError(error.message);
      throw error;
    }

    if (
      job.name === PROTECTED_EXECUTION_JOB ||
      isProtectedExecutionJob(job.data)
    ) {
      if (
        job.name !== PROTECTED_EXECUTION_JOB ||
        !isProtectedExecutionJob(job.data)
      ) {
        throw new UnrecoverableError(
          'Protected execution job contract did not match.',
        );
      }
      if (
        !this.runtime &&
        (this.activation
          ? !this.activation.isProtected
          : this.configService.get<string>('NODE_ENV') !== 'test' ||
            this.configService.get<boolean>(
              'EXECUTION_PROTECTED_ENQUEUE_ENABLED',
              false,
            ) !== true)
      ) {
        throw new UnrecoverableError('Protected execution is disabled.');
      }
      try {
        return await this.protectedWorker.run(
          job as Parameters<ProtectedExecutionWorker['run']>[0],
          token,
        );
      } catch (error) {
        if (
          error instanceof DelayedError ||
          error instanceof UnrecoverableError
        )
          throw error;
        throw new Error('Protected execution could not be processed safely.');
      }
    }

    if (job.name !== 'execute') {
      throw new UnrecoverableError('Execution job name is unsupported.');
    }
    this.logger.log(
      `Execution ${job.data.executionId} started (attempt ${job.attemptsMade + 1}).`,
    );

    try {
      const result = await this.executionProvider.execute(job.data.request, {
        providerSubmissionReference: job.data.providerSubmissionReference,
        onSubmissionCreated: async (reference) => {
          await job.updateData({
            ...job.data,
            providerSubmissionReference: reference,
          });
        },
      });

      this.logger.log(
        `Execution ${job.data.executionId} completed with ${result.status}.`,
      );
      return result;
    } catch (error) {
      if (error instanceof ExecutionValidationError) {
        throw new UnrecoverableError(error.message);
      }

      if (error instanceof ExecutionInfrastructureError && !error.retryable) {
        throw new UnrecoverableError(error.message);
      }

      throw error;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
  }
}
