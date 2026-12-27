import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  OnApplicationShutdown,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import { createExecutionRedisConnection } from '../execution/execution.queue.js';
import {
  SUBMISSION_QUEUE_NAME,
  type SubmissionJobPayload,
} from './submission.queue.js';
import {
  SUBMISSION_WORKER_RUNTIME_CONFIG,
  type SubmissionWorkerRuntimeConfig,
} from './submission-worker-runtime.config.js';
import {
  SUBMISSION_PROCESSING,
  assertProductionSubmissionProcessing,
  type SubmissionProcessingImplementation,
} from './submission-processing.contract.js';
import { SubmissionJobProcessor } from './submission-job.processor.js';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';
import { assertRuntimeProvider } from '../../config/runtime-provider.authorization.js';
import type { RuntimeRedisClient } from '../../config/runtime-resource.verifier.js';
import {
  SUBMISSION_EXECUTION_PROVIDER,
  type SubmissionExecutionProvider,
} from './submission-execution-provider.js';

export function createSubmissionWorkerRedisConnection(config: ConfigService) {
  return {
    ...createExecutionRedisConnection(config),
    maxRetriesPerRequest: null,
    enableOfflineQueue: true,
    connectTimeout: 3000,
    retryStrategy: (attempt: number) => Math.min(2000, 250 * attempt),
  };
}

@Injectable()
export class SubmissionWorkerService
  implements OnModuleInit, OnApplicationShutdown
{
  private worker?: Worker<SubmissionJobPayload>;
  private lastDiagnostic = 0;
  constructor(
    private readonly processor: SubmissionJobProcessor,
    private readonly config: ConfigService,
    @Inject(SUBMISSION_WORKER_RUNTIME_CONFIG)
    private readonly runtime: SubmissionWorkerRuntimeConfig,
    @Optional()
    @Inject(SUBMISSION_PROCESSING)
    private readonly processing?: SubmissionProcessingImplementation,
    @Optional() private readonly authorization?: ProtectedRuntimeService,
    @Optional()
    @Inject(SUBMISSION_EXECUTION_PROVIDER)
    private readonly provider?: SubmissionExecutionProvider,
  ) {}
  async onModuleInit(): Promise<void> {
    if (!this.runtime.enabled) return;
    assertProductionSubmissionProcessing(this.processing);
    if (this.authorization) {
      if (!this.provider)
        throw new Error('Submission DI provider unavailable.');
      assertRuntimeProvider(this.authorization, this.provider, 'SUBMIT');
    } else if (
      this.config.get('NODE_ENV') !== 'test' &&
      process.env.NODE_ENV !== 'test'
    )
      throw new Error('Submission runtime authorization unavailable.');
    this.worker = new Worker(
      SUBMISSION_QUEUE_NAME,
      (job, token) => this.processor.process(job, token),
      {
        connection: createSubmissionWorkerRedisConnection(this.config),
        concurrency: this.runtime.concurrency,
        lockDuration: 60000,
        lockRenewTime: 20000,
        maxStalledCount: 1,
        autorun: false,
      },
    );
    this.worker.on('error', () => {
      this.authorization?.revokeRedis();
      this.processor.signalInfrastructureLoss();
      if (Date.now() - this.lastDiagnostic >= 30000) {
        this.lastDiagnostic = Date.now();
        new Logger('SubmissionWorker').warn(
          'Submission worker infrastructure unavailable.',
        );
      }
    });
    this.worker.on('ioredis:close', () => {
      this.authorization?.revokeRedis();
      this.processor.signalInfrastructureLoss();
    });
    const worker = this.worker;
    const start = async () => {
      this.authorization?.assert('SUBMIT_PROCESS');
      if (worker.isPaused()) await worker.resume();
      if (!worker.isRunning())
        void worker.run().catch(() => {
          this.authorization?.revokeRedis();
          this.processor.signalInfrastructureLoss();
        });
      await worker.waitUntilReady();
    };
    if (this.authorization) {
      this.authorization.registerRedis(
        'submission-worker',
        async () => (await worker.client) as unknown as RuntimeRedisClient,
      );
      this.authorization.registerRedis(
        'submission-worker-blocking',
        async () =>
          await (
            worker as unknown as {
              blockingConnection: { client: Promise<RuntimeRedisClient> };
            }
          ).blockingConnection.client,
      );
      await this.authorization.startWhenAuthorized(
        'SUBMIT_PROCESS',
        start,
        () => {
          this.processor.signalInfrastructureLoss();
          return worker.pause(true);
        },
      );
    } else await start();
  }
  async onApplicationShutdown(): Promise<void> {
    const worker = this.worker;
    this.worker = undefined;
    if (!worker) return;
    await worker.pause(true);
    const drained = await this.processor.shutdown(
      this.runtime.shutdownTimeoutMs,
    );
    await worker.close(!drained);
  }
}
