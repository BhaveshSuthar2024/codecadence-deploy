import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';
import type { RuntimeRedisClient } from '../../config/runtime-resource.verifier.js';

import {
  createSubmissionQueue,
  createSubmissionRedisConnection,
  SUBMISSION_QUEUE_FACTORY,
  SubmissionQueueService,
  type SubmissionQueueFactory,
} from './submission.queue.js';

@Module({
  providers: [
    {
      provide: SUBMISSION_QUEUE_FACTORY,
      inject: [
        ConfigService,
        { token: ProtectedRuntimeService, optional: true },
      ],
      useFactory: (
        configService: ConfigService,
        runtime?: ProtectedRuntimeService,
      ): SubmissionQueueFactory => {
        if (runtime?.protected) {
          const queue = createSubmissionQueue(
            createSubmissionRedisConnection(configService),
            true,
          );
          runtime.registerRedis(
            'submission-queue',
            async () => (await queue.client) as unknown as RuntimeRedisClient,
          );
          return () => queue;
        }
        // Queue construction is lazy; API startup does not depend on Redis.
        return () =>
          createSubmissionQueue(createSubmissionRedisConnection(configService));
      },
    },
    SubmissionQueueService,
  ],
  exports: [SubmissionQueueService],
})
export class SubmissionQueueModule {}
