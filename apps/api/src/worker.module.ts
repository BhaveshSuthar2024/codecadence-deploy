import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  createDatabaseOptions,
  initializeRuntimeDataSource,
} from './config/database.config.js';
import { RateLimitModule } from './common/rate-limiting/rate-limit.module.js';
import {
  snapshotConfigModule,
  assertBootstrapSnapshot,
  type BootstrapConfiguration,
} from './config/runtime-bootstrap.configuration.js';
import { ProtectedRuntimeModule } from './config/protected-runtime.module.js';
import { runtimeConnectionName } from './config/runtime-resource.verifier.js';
import { ExecutionProviderModule } from './judging/execution/execution-provider.module.js';
import { ExecutionWorker } from './judging/execution/execution.worker.js';
import { ProtectedExecutionWorker } from './judging/execution/protected-execution.worker.js';
import { ExecutionLifecyclePersistenceService } from './judging/execution/execution-lifecycle.persistence.js';
import { ExecutionTerminalService } from './judging/execution/execution-terminal.service.js';
import { ExecutionActivationModule } from './config/execution-activation.module.js';
import type { ExecutionStartupAuthorization } from './config/execution-activation.policy.js';

@Module({
  imports: [ExecutionProviderModule, RateLimitModule],
  providers: [
    ExecutionWorker,
    ProtectedExecutionWorker,
    ExecutionLifecyclePersistenceService,
    ExecutionTerminalService,
  ],
})
export class WorkerModule {}

export namespace WorkerModule {
  export function withStartupAuthorization(
    authorization: ExecutionStartupAuthorization,
    configuration: BootstrapConfiguration,
  ): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        snapshotConfigModule(configuration),
        TypeOrmModule.forRootAsync({
          inject: [ConfigService],
          dataSourceFactory: initializeRuntimeDataSource,
          useFactory: createDatabaseOptions,
        }),
        ExecutionActivationModule.forRoot(authorization),
      ],
    };
  }
  export function forRuntime(
    configuration: BootstrapConfiguration,
  ): DynamicModule {
    if (
      !configuration.snapshot ||
      configuration.stage41 ||
      configuration.snapshot.role !== 'RUN_WORKER'
    )
      throw new Error('Run worker application snapshot required.');
    assertBootstrapSnapshot(configuration, 'RUN_WORKER');
    return {
      module: WorkerModule,
      imports: [
        snapshotConfigModule(configuration),
        TypeOrmModule.forRootAsync({
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({
            ...createDatabaseOptions(config),
            applicationName: runtimeConnectionName(configuration.snapshot!),
          }),
          dataSourceFactory: initializeRuntimeDataSource,
        }),
        ProtectedRuntimeModule.forRoot(configuration.snapshot),
      ],
    };
  }
}
