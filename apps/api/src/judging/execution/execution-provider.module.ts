import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';
import { protectExecutionProvider } from '../../config/runtime-provider.authorization.js';
import { EXECUTION_PROVIDER } from './execution-provider.js';

import { Language } from '../../problem-catalog/entities/language.entity.js';
import {
  executionProviderProvider,
  Judge0ExecutionProvider,
} from './judge0-execution.provider.js';

@Module({
  imports: [TypeOrmModule.forFeature([Language])],
  providers: [
    Judge0ExecutionProvider,
    {
      provide: EXECUTION_PROVIDER,
      inject: [
        Judge0ExecutionProvider,
        ConfigService,
        { token: ProtectedRuntimeService, optional: true },
      ],
      useFactory: protectExecutionProvider,
    },
  ],
  exports: [EXECUTION_PROVIDER],
})
export class ExecutionProviderModule {}
