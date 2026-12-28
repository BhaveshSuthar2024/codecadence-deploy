import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { createRequire } from 'node:module';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';
import type { RuntimeRedisClient } from '../../config/runtime-resource.verifier.js';
import { createExecutionRedisConnection } from '../../judging/execution/execution.queue.js';

import {
  RATE_LIMIT_REDIS,
  RateLimitService,
  type RateLimitRedisClient,
} from './rate-limit.service.js';

const require = createRequire(import.meta.url);
const Redis = require('ioredis') as new (
  options: Record<string, unknown>,
) => RateLimitRedisClient;

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: RATE_LIMIT_REDIS,
      inject: [
        ConfigService,
        { token: ProtectedRuntimeService, optional: true },
      ],
      useFactory: (
        configService: ConfigService,
        runtime?: ProtectedRuntimeService,
      ) => {
        const client = new Redis({
          ...createExecutionRedisConnection(configService),
          enableOfflineQueue: false,
          lazyConnect: true,
          disableClientInfo: true,
        });
        runtime?.registerRedis(
          'run-quota',
          async () => client as unknown as RuntimeRedisClient,
        );
        return client;
      },
    },
    RateLimitService,
  ],
  exports: [RateLimitService],
})
export class RateLimitModule {}
