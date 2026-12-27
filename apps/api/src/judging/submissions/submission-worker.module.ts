import { Module, type DynamicModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import {
  createDatabaseOptions,
  initializeRuntimeDataSource,
} from '../../config/database.config.js';
import {
  snapshotConfigModule,
  assertBootstrapSnapshot,
  type BootstrapConfiguration,
} from '../../config/runtime-bootstrap.configuration.js';
import { ProtectedRuntimeModule } from '../../config/protected-runtime.module.js';
import { runtimeConnectionName } from '../../config/runtime-resource.verifier.js';
import { ProtectedRuntimeService } from '../../config/protected-runtime.service.js';
import { protectSubmissionProvider } from '../../config/runtime-provider.authorization.js';
import {
  SUBMISSION_WORKER_CONFIG,
  createSubmissionWorkerConfig,
} from './submission-worker.config.js';
import {
  SUBMISSION_WORKER_RUNTIME_CONFIG,
  type SubmissionWorkerRuntimeConfig,
} from './submission-worker-runtime.config.js';
import {
  SUBMISSION_PROCESSING,
  assertProductionSubmissionProcessing,
  type SubmissionProcessingImplementation,
} from './submission-processing.contract.js';
import { SubmissionWorkerPersistence } from './submission-worker.persistence.js';
import { SubmissionJobProcessor } from './submission-job.processor.js';
import { SubmissionWorkerService } from './submission-worker.service.js';
import { SequentialSubmissionProcessor } from './submission-sequential.processor.js';
import { Judge0SubmissionProvider } from './judge0-submission.provider.js';
import { SUBMISSION_EXECUTION_PROVIDER } from './submission-execution-provider.js';
import { SubmissionFinalizationService } from './submission-finalization.service.js';

export function createSubmissionWorkerDatabaseOptions(
  config: ConfigService,
  runtime: SubmissionWorkerRuntimeConfig,
): TypeOrmModuleOptions {
  return {
    ...createDatabaseOptions(config),
    autoLoadEntities: false,
    entities: [],
    extra: {
      max: runtime.concurrency + 2,
      connectionTimeoutMillis: runtime.databaseAcquireTimeoutMs,
      idleTimeoutMillis: 30000,
    },
  };
}

@Module({})
export class SubmissionWorkerModule {
  static forRuntime(
    runtime: SubmissionWorkerRuntimeConfig,
    processing?: SubmissionProcessingImplementation,
    configuration?: BootstrapConfiguration,
  ): DynamicModule {
    // Check before Nest creates any database or Redis resources.
    if (processing) assertProductionSubmissionProcessing(processing);
    if (
      configuration &&
      (!configuration.snapshot ||
        configuration.stage41 ||
        configuration.snapshot.role !== 'SUBMISSION_WORKER')
    )
      throw new Error('Submission worker application snapshot required.');
    if (configuration)
      assertBootstrapSnapshot(configuration, 'SUBMISSION_WORKER');
    if (!configuration && process.env.NODE_ENV !== 'test')
      throw new Error('Explicit submission worker configuration required.');
    return {
      module: SubmissionWorkerModule,
      imports: [
        ...(configuration
          ? [
              snapshotConfigModule(configuration),
              ...(configuration.snapshot
                ? [ProtectedRuntimeModule.forRoot(configuration.snapshot)]
                : []),
            ]
          : [ConfigModule]),
        TypeOrmModule.forRootAsync({
          inject: [ConfigService],
          dataSourceFactory: initializeRuntimeDataSource,
          useFactory: (config: ConfigService) => ({
            ...createSubmissionWorkerDatabaseOptions(config, runtime),
            ...(configuration?.snapshot
              ? {
                  applicationName: runtimeConnectionName(
                    configuration.snapshot,
                  ),
                }
              : {}),
          }),
        }),
      ],
      providers: [
        {
          provide: SUBMISSION_WORKER_CONFIG,
          inject: [ConfigService],
          useFactory: createSubmissionWorkerConfig,
        },
        { provide: SUBMISSION_WORKER_RUNTIME_CONFIG, useValue: runtime },
        {
          provide: SUBMISSION_EXECUTION_PROVIDER,
          inject: [
            ConfigService,
            { token: ProtectedRuntimeService, optional: true },
          ],
          useFactory: (
            config: ConfigService,
            runtimeAuthorization?: ProtectedRuntimeService,
          ) =>
            protectSubmissionProvider(
              new Judge0SubmissionProvider(config),
              config,
              runtimeAuthorization,
            ),
        },
        SequentialSubmissionProcessor,
        processing
          ? { provide: SUBMISSION_PROCESSING, useValue: processing }
          : {
              provide: SUBMISSION_PROCESSING,
              useExisting: SequentialSubmissionProcessor,
            },
        SubmissionWorkerPersistence,
        SubmissionFinalizationService,
        SubmissionJobProcessor,
        SubmissionWorkerService,
      ],
    };
  }
}
