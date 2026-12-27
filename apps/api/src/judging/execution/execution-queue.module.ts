import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExecutionActivationPolicy } from '../../config/execution-activation.policy.js';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';
import type { RuntimeRedisClient } from '../../config/runtime-resource.verifier.js';

import {
  createExecutionQueue,
  createExecutionRedisConnection,
  EXECUTION_QUEUE,
  ExecutionQueueService,
} from './execution.queue.js';

export function createAuthorizedExecutionQueue(
  configService: ConfigService,
  activation?: ExecutionActivationPolicy,
  runtime?: ProtectedRuntimeService,
) {
  activation?.assertRuntimeAuthorized();
  // A genuinely disabled application needs PostgreSQL only. Constructing a
  // BullMQ Queue eagerly opens Redis even with skipMetasUpdate enabled.
  if (runtime && !runtime.protected) return null;
  const queue = createExecutionQueue(
    createExecutionRedisConnection(configService),
    Boolean(runtime),
  );
  runtime?.registerRedis(
    'run-queue',
    async () => (await queue.client) as unknown as RuntimeRedisClient,
  );
  return queue;
}

@Module({
  providers: [
    {
      provide: EXECUTION_QUEUE,
      inject: [
        ConfigService,
        { token: ExecutionActivationPolicy, optional: true },
        { token: ProtectedRuntimeService, optional: true },
      ],
      useFactory: (
        configService: ConfigService,
        activation?: ExecutionActivationPolicy,
        runtime?: ProtectedRuntimeService,
      ) => {
        // Protected integration preflight runs before NestFactory.create().
        // Do not construct BullMQ until that authorization is present.
        return createAuthorizedExecutionQueue(
          configService,
          activation,
          runtime,
        );
      },
    },
    ExecutionQueueService,
  ],
  exports: [ExecutionQueueService],
})
export class ExecutionQueueModule {}
