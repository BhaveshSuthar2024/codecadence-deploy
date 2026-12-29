import { ConfigService } from '@nestjs/config';
import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
  Optional,
} from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { runtimeFailureCode } from '../../config/runtime-diagnostic.js';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';

import { createExecutionRedisConnection } from '../execution/execution.queue.js';
import {
  SubmissionQueueAmbiguousException,
  SubmissionQueueConflictException,
  SubmissionQueueInfrastructureException,
} from './submission-queue.exception.js';

export const SUBMISSION_QUEUE_NAME = 'code-submissions';
export const SUBMISSION_JOB_NAME = 'judge-submission-v1';
export const SUBMISSION_QUEUE_FACTORY = Symbol('SUBMISSION_QUEUE_FACTORY');
let lastConnectionDiagnosticAt = 0;
const SUBMISSION_QUEUE_JOB_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
]);

export interface SubmissionJobPayload {
  version: 1;
  submissionId: string;
}

export type SubmissionQueueJob = Job<
  SubmissionJobPayload,
  void,
  typeof SUBMISSION_JOB_NAME
>;
export type SubmissionQueue = Queue<
  SubmissionJobPayload,
  void,
  typeof SUBMISSION_JOB_NAME
>;
export type SubmissionQueueState =
  'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'UNKNOWN';
export type SubmissionQueueFactory = () => SubmissionQueue;

export type SubmissionEnqueueResult = {
  kind: 'PRESENT';
  jobId: string;
};

export interface SubmissionQueueSnapshot {
  jobId: string;
  name: string;
  state: SubmissionQueueState;
  attemptsMade: number;
}
export type SubmissionQueueObservation =
  | { kind: 'MISSING' | 'INCOMPATIBLE' | 'UNAVAILABLE' }
  | {
      kind: 'MATCH';
      state: SubmissionQueueState;
      attemptsMade: number;
      queueState?:
        | 'waiting'
        | 'delayed'
        | 'active'
        | 'completed'
        | 'failed'
        | 'prioritized';
    };

export function assertSubmissionJobPayload(
  value: unknown,
): asserts value is SubmissionJobPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Submission job payload must be an object.');
  }

  const payload = value as Record<string, unknown>;
  const keys = Object.keys(payload).sort();
  if (
    keys.length !== 2 ||
    keys[0] !== 'submissionId' ||
    keys[1] !== 'version' ||
    payload.version !== 1 ||
    typeof payload.submissionId !== 'string' ||
    !SUBMISSION_QUEUE_JOB_ID.test(payload.submissionId)
  ) {
    throw new Error('Submission job payload is invalid.');
  }
}

export function createSubmissionQueue(
  connection: ReturnType<typeof createSubmissionRedisConnection>,
  skipMetasUpdate = false,
): SubmissionQueue {
  const queue = new Queue<
    SubmissionJobPayload,
    void,
    typeof SUBMISSION_JOB_NAME
  >(SUBMISSION_QUEUE_NAME, {
    connection,
    ...(skipMetasUpdate ? { skipMetasUpdate: true } : {}),
  });
  const onError = (error?: unknown) => {
    if (Date.now() - lastConnectionDiagnosticAt >= 30_000) {
      lastConnectionDiagnosticAt = Date.now();
      new Logger('SubmissionQueue').warn(
        `Submission queue connection failed; code=${runtimeFailureCode(error)}.`,
      );
    }
  };
  queue.on('error', onError);
  void queue.client
    .then((client) => client.on('error', onError))
    .catch(onError);
  void queue.waitUntilReady().catch(onError);
  return queue;
}

export function createSubmissionRedisConnection(configService: ConfigService) {
  const base = createExecutionRedisConnection(configService);
  return {
    ...base,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 3_000,
    commandTimeout: 5_000,
    retryStrategy: (attempt: number) => (attempt <= 2 ? 250 : null),
  };
}

@Injectable()
export class SubmissionQueueService implements OnApplicationShutdown {
  private queue: SubmissionQueue | null = null;

  constructor(
    @Inject(SUBMISSION_QUEUE_FACTORY)
    private readonly queueFactory: SubmissionQueueFactory,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  async enqueue(submissionId: string): Promise<SubmissionEnqueueResult> {
    assertRuntimePermission(this.runtime, 'SUBMIT_DISPATCH');
    const payload: SubmissionJobPayload = { version: 1, submissionId };
    assertSubmissionJobPayload(payload);
    const queue = this.getQueue();

    let addAttempted = false;
    try {
      const existing = await queue.getJob(submissionId);
      if (existing) return this.inspectExisting(existing, payload);

      addAttempted = true;
      await queue.add(SUBMISSION_JOB_NAME, payload, {
        jobId: submissionId,
        attempts: 1,
        removeOnComplete: { age: 86_400, count: 1_000 },
        removeOnFail: { age: 604_800, count: 1_000 },
      });
      const retained = await queue.getJob(submissionId);
      if (!retained) throw new SubmissionQueueAmbiguousException(submissionId);
      return this.inspectExisting(retained, payload);
    } catch (error) {
      if (error instanceof SubmissionQueueConflictException) {
        throw error;
      }
      if (error instanceof SubmissionQueueAmbiguousException) {
        await this.resetQueue(queue);
        throw error;
      }
      if (addAttempted || this.isConnectionError(error)) {
        await this.resetQueue(queue);
        throw new SubmissionQueueAmbiguousException(submissionId);
      }
      await this.resetQueue(queue);
      throw new SubmissionQueueInfrastructureException(submissionId);
    }
  }

  async inspect(submissionId: string): Promise<SubmissionQueueSnapshot | null> {
    if (!SUBMISSION_QUEUE_JOB_ID.test(submissionId)) {
      throw new Error('Submission ID must be a UUID.');
    }

    const queue = this.getQueue();
    try {
      const job = await queue.getJob(submissionId);
      if (!job) return null;
      return {
        jobId: submissionId,
        name: job.name,
        state: this.mapState(await job.getState()),
        attemptsMade: job.attemptsMade,
      };
    } catch {
      await this.resetQueue(queue);
      throw new SubmissionQueueInfrastructureException(submissionId);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    const queue = this.queue;
    if (queue) await this.resetQueue(queue);
  }

  async observe(submissionId: string): Promise<SubmissionQueueObservation> {
    assertSubmissionJobPayload({ version: 1, submissionId });
    const queue = this.getQueue();
    try {
      const job = await queue.getJob(submissionId);
      if (!job) return { kind: 'MISSING' };
      try {
        this.inspectExisting(job, { version: 1, submissionId });
      } catch {
        return { kind: 'INCOMPATIBLE' };
      }
      const rawState = await job.getState();
      const state = this.mapState(rawState);
      return state === 'UNKNOWN'
        ? { kind: 'UNAVAILABLE' }
        : {
            kind: 'MATCH',
            state,
            attemptsMade: job.attemptsMade,
            queueState: rawState as
              | 'waiting'
              | 'delayed'
              | 'active'
              | 'completed'
              | 'failed'
              | 'prioritized',
          };
    } catch {
      await this.resetQueue(queue);
      return { kind: 'UNAVAILABLE' };
    }
  }

  private getQueue(): SubmissionQueue {
    this.runtime?.assertRedisResource();
    return (this.queue ??= this.queueFactory());
  }

  private async resetQueue(queue: SubmissionQueue): Promise<void> {
    if (this.queue !== queue) return;
    this.queue = null;
    await queue.close().catch(() => undefined);
  }

  private inspectExisting(
    job: SubmissionQueueJob,
    payload: SubmissionJobPayload,
  ): SubmissionEnqueueResult {
    try {
      assertSubmissionJobPayload(job.data);
    } catch {
      throw new SubmissionQueueConflictException(payload.submissionId);
    }
    if (
      job.name !== SUBMISSION_JOB_NAME ||
      job.id !== payload.submissionId ||
      job.data.version !== payload.version ||
      job.data.submissionId !== payload.submissionId
    ) {
      throw new SubmissionQueueConflictException(payload.submissionId);
    }
    return { kind: 'PRESENT', jobId: payload.submissionId };
  }

  private isConnectionError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const code =
      (error as { code?: string; cause?: { code?: string } }).code ??
      (error as { cause?: { code?: string } }).cause?.code;
    return typeof code === 'string' && CONNECTION_ERROR_CODES.has(code);
  }

  private mapState(state: string): SubmissionQueueState {
    if (state === 'completed') return 'COMPLETED';
    if (state === 'failed') return 'FAILED';
    if (state === 'active') return 'RUNNING';
    if (state === 'waiting' || state === 'delayed' || state === 'prioritized') {
      return 'QUEUED';
    }
    return 'UNKNOWN';
  }
}
