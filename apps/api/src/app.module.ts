import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { ProfilesModule } from './profiles/profiles.module.js';
import { CredentialsModule } from './credentials/credentials.module.js';
import { IdentitiesModule } from './identities/identities.module.js';
import { SessionsModule } from './sessions/sessions.module.js';
import { TokensModule } from './tokens/tokens.module.js';
import { AuditModule } from './audit/audit.module.js';

import {
  snapshotConfigModule,
  assertBootstrapSnapshot,
  type BootstrapConfiguration,
} from './config/runtime-bootstrap.configuration.js';
import { ProtectedRuntimeModule } from './config/protected-runtime.module.js';
import { runtimeConnectionName } from './config/runtime-resource.verifier.js';
import { MailModule } from './mail/mail.module.js';
import { ProblemCatalogModule } from './problem-catalog/problem-catalog.module.js';
import { ProblemAssessmentModule } from './problem-assessment/problem-assessment.module.js';
import { JudgingModule } from './judging/judging.module.js';
import { LearnerActivityModule } from './learner-activity/learner-activity.module.js';
import { ProblemStatisticsModule } from './problem-statistics/problem-statistics.module.js';
import {
  createDatabaseOptions,
  initializeRuntimeDataSource,
} from './config/database.config.js';
import { ExecutionActivationModule } from './config/execution-activation.module.js';
import type { ExecutionStartupAuthorization } from './config/execution-activation.policy.js';

@Module({
  imports: [
    UsersModule,
    ProfilesModule,
    CredentialsModule,
    IdentitiesModule,
    SessionsModule,
    TokensModule,
    AuditModule,
    AuthModule,
    MailModule,
    ProblemCatalogModule,
    ProblemAssessmentModule,
    JudgingModule,
    LearnerActivityModule,
    ProblemStatisticsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

export namespace AppModule {
  export function withStartupAuthorization(
    authorization: ExecutionStartupAuthorization,
    configuration: BootstrapConfiguration,
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        snapshotConfigModule(configuration),
        TypeOrmModule.forRootAsync({
          inject: [ConfigService],
          dataSourceFactory: initializeRuntimeDataSource,
          useFactory: (config: ConfigService) => ({
            ...createDatabaseOptions(config),
            ...(configuration.snapshot?.profile !== 'DISABLED' &&
            configuration.snapshot
              ? {
                  applicationName: runtimeConnectionName(
                    configuration.snapshot,
                  ),
                }
              : {}),
          }),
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
      configuration.snapshot.role !== 'API'
    )
      throw new Error('API application snapshot required.');
    assertBootstrapSnapshot(configuration, 'API');
    return {
      module: AppModule,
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
