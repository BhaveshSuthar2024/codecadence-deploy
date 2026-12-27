import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CsrfGuard } from '../auth/guards/csrf.guard.js';
import { OnboardingCompleteGuard } from '../auth/guards/onboarding-complete.guard.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { ProblemCatalogModule } from '../problem-catalog/problem-catalog.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { SubmissionTestResult } from './entities/submission-test-result.entity.js';
import { Submission } from './entities/submission.entity.js';
import { SubmissionJudgeAttempt } from './submissions/entities/submission-judge-attempt.entity.js';
import { SubmissionDispatchOutbox } from './submissions/entities/submission-dispatch-outbox.entity.js';
import { SubmissionQuotaState } from './submissions/entities/submission-quota-state.entity.js';
import { SubmissionTestResultsService } from './submission-test-results.service.js';
import { SubmissionsService } from './submissions.service.js';
import { ExecutionQueueModule } from './execution/execution-queue.module.js';
import { ExecutionProviderModule } from './execution/execution-provider.module.js';
import { ExecutionController } from './execution/execution.controller.js';
import { ExecutionEnqueueService } from './execution/execution-enqueue.service.js';
import { ExecutionService } from './execution/execution.service.js';
import { RateLimitModule } from '../common/rate-limiting/rate-limit.module.js';
import { ExecutionEnqueueAttempt } from './execution/entities/execution-enqueue-attempt.entity.js';
import { ExecutionIdempotencyKey } from './execution/entities/execution-idempotency-key.entity.js';
import { ExecutionIdempotencyGeneration } from './execution/entities/execution-idempotency-generation.entity.js';
import { ExecutionLifecycle } from './execution/entities/execution-lifecycle.entity.js';
import { ExecutionLifecyclePersistenceService } from './execution/execution-lifecycle.persistence.js';
import { ExecutionReconciliationService } from './execution/execution-reconciliation.service.js';
import { ExecutionReconciliationScheduler } from './execution/execution-reconciliation.scheduler.js';
import { ExecutionTerminalService } from './execution/execution-terminal.service.js';
import { SubmissionFinalizationService } from './submissions/submission-finalization.service.js';
import {
  SubmissionController,
  ProblemSubmissionController,
} from './submissions/submission.controller.js';
import { SubmissionApiService } from './submissions/submission-api.service.js';
import { SubmissionScheduler } from './submissions/submission.scheduler.js';
import {
  SUBMISSION_BUDGET_PROFILE,
  selectSubmissionBudgetProfile,
} from './submissions/submission-processing-budget.js';
import {
  SUBMISSION_CONFIG,
  createSubmissionConfig,
} from './submissions/submission.config.js';
import { SubmissionAdmissionGate } from './submissions/submission-admission.gate.js';
import { SubmissionCreationService } from './submissions/submission-creation.service.js';
import { SubmissionQueueModule } from './submissions/submission-queue.module.js';
import { SubmissionDispatchService } from './submissions/submission-dispatch.service.js';
import { SubmissionWorkerPersistence } from './submissions/submission-worker.persistence.js';
import { SubmissionReconciliationService } from './submissions/submission-reconciliation.service.js';
import {
  SUBMISSION_RECONCILIATION_CONFIG,
  createSubmissionReconciliationConfig,
} from './submissions/submission-reconciliation.config.js';
import {
  SUBMISSION_WORKER_CONFIG,
  createSubmissionWorkerConfig,
} from './submissions/submission-worker.config.js';
import {
  SUBMISSION_DISPATCH_CONFIG,
  createSubmissionDispatchConfig,
} from './submissions/submission-dispatch.config.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Submission,
      SubmissionTestResult,
      SubmissionJudgeAttempt,
      SubmissionDispatchOutbox,
      SubmissionQuotaState,
      ExecutionEnqueueAttempt,
      ExecutionIdempotencyKey,
      ExecutionIdempotencyGeneration,
      ExecutionLifecycle,
    ]),
    ProblemCatalogModule,
    SessionsModule,
    ExecutionQueueModule,
    SubmissionQueueModule,
    ExecutionProviderModule,
    RateLimitModule,
  ],
  controllers: [
    ExecutionController,
    SubmissionController,
    ProblemSubmissionController,
  ],
  providers: [
    SubmissionsService,
    SubmissionTestResultsService,
    ExecutionService,
    ExecutionEnqueueService,
    SessionAuthGuard,
    OnboardingCompleteGuard,
    CsrfGuard,
    ExecutionLifecyclePersistenceService,
    ExecutionTerminalService,
    ExecutionReconciliationService,
    ExecutionReconciliationScheduler,
    {
      provide: SUBMISSION_CONFIG,
      inject: [ConfigService],
      useFactory: createSubmissionConfig,
    },
    SubmissionAdmissionGate,
    SubmissionCreationService,
    {
      provide: SUBMISSION_BUDGET_PROFILE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        selectSubmissionBudgetProfile(
          config.get('SUBMISSION_CAPABILITY_PROFILE', ''),
        ),
    },
    SubmissionScheduler,
    {
      provide: SUBMISSION_DISPATCH_CONFIG,
      inject: [ConfigService],
      useFactory: createSubmissionDispatchConfig,
    },
    SubmissionDispatchService,
    {
      provide: SUBMISSION_WORKER_CONFIG,
      inject: [ConfigService],
      useFactory: createSubmissionWorkerConfig,
    },
    SubmissionWorkerPersistence,
    SubmissionFinalizationService,
    SubmissionApiService,
    {
      provide: SUBMISSION_RECONCILIATION_CONFIG,
      inject: [ConfigService],
      useFactory: createSubmissionReconciliationConfig,
    },
    SubmissionReconciliationService,
  ],
  exports: [
    SubmissionsService,
    SubmissionTestResultsService,
    ExecutionQueueModule,
    ExecutionLifecyclePersistenceService,
    SubmissionAdmissionGate,
    SubmissionCreationService,
    SubmissionDispatchService,
    SubmissionWorkerPersistence,
    SubmissionFinalizationService,
    SubmissionReconciliationService,
  ],
})
export class JudgingModule {}
