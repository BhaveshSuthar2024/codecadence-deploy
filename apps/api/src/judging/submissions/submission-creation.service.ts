import {
  calculateSubmissionBudget,
  DEPLOYMENT_BUDGET_PROFILE,
  SUBMISSION_BUDGET_PROFILE,
  type ProcessingBudgetProfile,
} from './submission-processing-budget.js';
import { randomUUID } from 'node:crypto';
import {
  SUBMISSION_WORKER_CONFIG,
  type SubmissionWorkerConfig,
} from './submission-worker.config.js';
import {
  FINAL_STDOUT_512K_V1,
  validateExpectedOutput,
  deriveSubmissionWallTime,
} from './submission-output-policy.js';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';

import { Language } from '../../problem-catalog/entities/language.entity.js';
import {
  Problem,
  ProblemJudgeMode,
  ProblemOutputComparison,
  ProblemPublicationStatus,
} from '../../problem-catalog/entities/problem.entity.js';
import {
  ProblemTestCase,
  TestCaseVisibility,
  TestCaseValidationStatus,
} from '../../problem-assessment/entities/problem-test-case.entity.js';
import {
  Submission,
  SubmissionStatus,
  SubmissionTestVerdict,
} from '../entities/submission.entity.js';
import { SubmissionTestResult } from '../entities/submission-test-result.entity.js';
import {
  SubmissionDispatchOutbox,
  SubmissionDispatchState,
} from './entities/submission-dispatch-outbox.entity.js';
import {
  SUBMISSION_CONFIG,
  type SubmissionConfig,
} from './submission.config.js';
import { SubmissionAdmissionGate } from './submission-admission.gate.js';
import { SubmissionCreationException } from './submission-creation.exception.js';
import {
  SubmissionCreationRetryableException,
  SubmissionIdempotencyConflictException,
} from './submission-creation.exception.js';
import { createSubmissionFingerprint } from './submission-fingerprint.js';
import {
  SUBMISSION_QUOTA_TEST_AUTHORIZATION,
  assertSubmissionQuotaTestAuthorized,
  type SubmissionQuotaTestAuthorization,
} from './submission-quota.activation.js';
import {
  lockSubmissionQuota,
  evaluateSubmissionQuota,
  recordSubmissionQuotaAdmission,
  SubmissionQuotaSnapshotRetry,
  type LockedSubmissionQuota,
} from './submission-quota.persistence.js';
import {
  isUncertainSubmissionTransaction,
  submissionDatabaseCode,
} from './submission-transaction.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SUPPORTED_LANGUAGE_SLUGS = new Set([
  'cpp',
  'python',
  'java',
  'javascript',
]);
const IDEMPOTENCY_UNIQUE_INDEX = 'uq_submissions_user_idempotency';
const MAX_CREATION_ATTEMPTS = 3;
const ABSOLUTE_SOURCE_CODE_MAX_BYTES = 8 * 1024 * 1024;
const RETRYABLE_TRANSACTION_CODES = new Set(['40001', '40P01']);

export interface CreateSubmissionRequest {
  ownerUserId: string;
  problemId: string;
  languageId: number;
  sourceCode: string;
  idempotencyKey: string;
}

export interface CreateSubmissionResult {
  submissionId: string;
  status: SubmissionStatus;
  replayed: boolean;
}

interface LockedTestCase {
  id: string;
  problem_id: string;
  input: string;
  expected_output: string;
  visibility: TestCaseVisibility;
  sort_order: number;
}

@Injectable()
export class SubmissionCreationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly admissionGate: SubmissionAdmissionGate,
    @Inject(SUBMISSION_CONFIG)
    private readonly config: SubmissionConfig,
    @Optional()
    @Inject(SUBMISSION_BUDGET_PROFILE)
    private readonly budgetProfile: ProcessingBudgetProfile = DEPLOYMENT_BUDGET_PROFILE,
    @Optional()
    @Inject(SUBMISSION_WORKER_CONFIG)
    private readonly workerConfig?: SubmissionWorkerConfig,
    @Optional()
    @Inject(SUBMISSION_QUOTA_TEST_AUTHORIZATION)
    private readonly quotaAuthorization?: SubmissionQuotaTestAuthorization,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  async create(
    request: CreateSubmissionRequest,
  ): Promise<CreateSubmissionResult> {
    const fingerprint = this.validateImmutableRequest(request);
    this.runtime?.assertDatabaseRead(this.dataSource);

    if (this.runtime?.requiresAdmissionFence) {
      const existing = await this.findExisting(
        request.ownerUserId,
        request.idempotencyKey,
      );
      if (existing) return this.resolveExisting(existing, fingerprint);
      try {
        return await this.runtime.withAdmission(
          'SUBMIT',
          () => this.createNew(request, fingerprint),
          {
            userId: request.ownerUserId,
            idempotencyKey: request.idempotencyKey,
          },
        );
      } catch (error) {
        const replay = await this.findExisting(
          request.ownerUserId,
          request.idempotencyKey,
        );
        if (replay) return this.resolveExisting(replay, fingerprint);
        throw error;
      }
    }
    return this.createNew(request, fingerprint);
  }
  private async createNew(
    request: CreateSubmissionRequest,
    fingerprint: string,
  ): Promise<CreateSubmissionResult> {
    const smokeWorkId =
      this.runtime?.snapshot.profile === 'PROTECTED_PRODUCTION'
        ? randomUUID()
        : undefined;
    if (smokeWorkId) await this.runtime!.bindSmokeWork('SUBMIT', smokeWorkId);
    for (let attempt = 1; attempt <= MAX_CREATION_ATTEMPTS; attempt += 1) {
      const existing = await this.findExisting(
        request.ownerUserId,
        request.idempotencyKey,
      );
      if (existing) return this.resolveExisting(existing, fingerprint);

      try {
        return await this.dataSource.transaction(
          'REPEATABLE READ',
          async (manager) => {
            const existingInTransaction = await this.findExisting(
              request.ownerUserId,
              request.idempotencyKey,
              manager,
            );
            if (existingInTransaction) {
              return this.resolveExisting(existingInTransaction, fingerprint);
            }

            this.admissionGate.assertNewSubmissionAllowed();
            this.validateMutableRequest(request);
            if (this.runtime)
              assertRuntimePermission(
                this.runtime,
                'SUBMIT_ADMIT',
                this.dataSource,
              );
            else
              assertSubmissionQuotaTestAuthorized(
                this.dataSource,
                this.quotaAuthorization,
              );
            await manager.query(
              "SELECT set_config('lock_timeout','1000',true), set_config('statement_timeout','3000',true)",
            );
            const quota = await lockSubmissionQuota(
              manager,
              request.ownerUserId,
            );
            const existingAfterQuotaLock = await this.findExisting(
              request.ownerUserId,
              request.idempotencyKey,
              manager,
            );
            if (existingAfterQuotaLock)
              return this.resolveExisting(existingAfterQuotaLock, fingerprint);
            if (this.runtime)
              assertRuntimePermission(
                this.runtime,
                'SUBMIT_ADMIT',
                this.dataSource,
              );
            return this.createInTransaction(
              manager,
              request,
              fingerprint,
              quota,
              smokeWorkId,
            );
          },
        );
      } catch (error) {
        if (this.isIdempotencyUniqueViolation(error)) {
          const winner = await this.findExisting(
            request.ownerUserId,
            request.idempotencyKey,
          );
          if (!winner) throw new SubmissionCreationRetryableException();
          return this.resolveExisting(winner, fingerprint);
        }
        if (isUncertainSubmissionTransaction(error)) {
          const winner = await this.findExisting(
            request.ownerUserId,
            request.idempotencyKey,
          );
          if (winner) return this.resolveExisting(winner, fingerprint);
          throw new SubmissionCreationRetryableException();
        }
        if (
          this.isRetryableTransactionFailure(error) &&
          attempt < MAX_CREATION_ATTEMPTS
        ) {
          await this.backoff(attempt);
          continue;
        }
        if (this.isRetryableTransactionFailure(error)) {
          throw new SubmissionCreationRetryableException();
        }
        if (['55P03', '57014'].includes(submissionDatabaseCode(error) ?? ''))
          throw new SubmissionCreationRetryableException();
        throw error;
      }
    }

    throw new SubmissionCreationRetryableException();
  }

  private async createInTransaction(
    manager: EntityManager,
    request: CreateSubmissionRequest,
    fingerprint: string,
    quota: LockedSubmissionQuota,
    smokeWorkId?: string,
  ): Promise<CreateSubmissionResult> {
    const problem = await this.lockProblem(manager, request.problemId);
    const language = await this.lockLanguage(manager, request.languageId);
    const { testCases, snapshotSizeBytes } = await this.selectTestCases(
      manager,
      problem.id,
    );
    const limits = this.resolveExecutionLimits(problem);
    const budget = calculateSubmissionBudget(
      {
        testCount: testCases.length,
        runtimeWallMs: limits.wallTimeMs,
        providerLanguageId: language.judge_language_id,
        maxDurationMs: this.config.maxProcessingDurationMs,
        workerLeaseMs: this.workerConfig?.leaseMs ?? 60000,
      },
      this.budgetProfile,
    );
    if (budget.kind !== 'SUPPORTED')
      throw new SubmissionCreationException(
        'SUBMISSION_PROCESSING_BUDGET_UNSUPPORTED',
        'This submission cannot be admitted under the current execution policy.',
      );

    const quotaAdmission = await evaluateSubmissionQuota(manager, quota);
    const createdAt = quotaAdmission.at;
    const processingDeadline = new Date(
      createdAt.getTime() + this.config.maxProcessingDurationMs,
    );
    const submission = manager.create(Submission, {
      ...(smokeWorkId ? { id: smokeWorkId } : {}),
      user_id: request.ownerUserId,
      problem_id: problem.id,
      language_id: language.id,
      source_code: request.sourceCode,
      status: SubmissionStatus.QUEUED,
      verdict: null,
      judging_schema_version: 1,
      output_policy_snapshot: FINAL_STDOUT_512K_V1,
      runtime_ms: null,
      memory_kb: null,
      passed_test_count: 0,
      total_test_count: testCases.length,
      cpu_time_limit_ms_snapshot: limits.cpuTimeMs,
      wall_time_limit_ms_snapshot: limits.wallTimeMs,
      memory_limit_mb_snapshot: limits.memoryMb,
      provider_language_id_snapshot: language.judge_language_id,
      output_comparison_snapshot: problem.output_comparison,
      judge_mode_snapshot: problem.judge_mode,
      snapshot_size_bytes: snapshotSizeBytes,
      judge_message: null,
      test_set_version: problem.test_set_version,
      judge_job_id: null,
      judge_attempts: 0,
      judge_started_at: null,
      judged_at: null,
      worker_claim_token: null,
      worker_claim_version: '0',
      lease_expires_at: null,
      current_test_ordinal: null,
      processing_deadline_at: processingDeadline,
      idempotency_key: request.idempotencyKey,
      request_fingerprint: fingerprint,
      created_at: createdAt,
      updated_at: createdAt,
    });
    const savedSubmission = await manager.save(Submission, submission);

    const testResults = testCases.map((testCase, ordinal) =>
      manager.create(SubmissionTestResult, {
        submission_id: savedSubmission.id,
        ordinal,
        problem_id: problem.id,
        test_case_id: testCase.id,
        visibility: testCase.visibility,
        verdict: SubmissionTestVerdict.NOT_RUN,
        runtime_ms: null,
        memory_kb: null,
        actual_output: null,
        input_snapshot: testCase.input,
        expected_output_snapshot: testCase.expected_output,
      }),
    );
    await manager.save(SubmissionTestResult, testResults);

    const outbox = manager.create(SubmissionDispatchOutbox, {
      submission_id: savedSubmission.id,
      job_id: savedSubmission.id,
      state: SubmissionDispatchState.PENDING,
      claim_token: null,
      claim_version: '0',
      lease_expires_at: null,
      dispatch_attempts: 0,
      next_attempt_at: createdAt,
      dispatched_at: null,
      abandoned_at: null,
      last_error_code: null,
      last_error_message: null,
      created_at: createdAt,
      updated_at: createdAt,
    });
    await manager.save(SubmissionDispatchOutbox, outbox);
    await recordSubmissionQuotaAdmission(
      manager,
      quota,
      quotaAdmission,
      savedSubmission.id,
    );
    if (this.runtime)
      assertRuntimePermission(this.runtime, 'SUBMIT_ADMIT', this.dataSource);

    return {
      submissionId: savedSubmission.id,
      status: SubmissionStatus.QUEUED,
      replayed: false,
    };
  }

  private validateImmutableRequest(request: CreateSubmissionRequest): string {
    if (
      !UUID_PATTERN.test(request.ownerUserId) ||
      !UUID_PATTERN.test(request.problemId) ||
      !UUID_PATTERN.test(request.idempotencyKey) ||
      !Number.isSafeInteger(request.languageId) ||
      request.languageId < 1 ||
      request.languageId > 32767 ||
      typeof request.sourceCode !== 'string' ||
      request.sourceCode.length === 0 ||
      request.sourceCode.trim().length === 0 ||
      request.sourceCode.includes('\0') ||
      !this.hasWellFormedUnicode(request.sourceCode) ||
      Buffer.byteLength(request.sourceCode, 'utf8') >
        ABSOLUTE_SOURCE_CODE_MAX_BYTES
    ) {
      throw new SubmissionCreationException(
        'SUBMISSION_INVALID_REQUEST',
        'The submission request is invalid.',
      );
    }
    return createSubmissionFingerprint({
      problemId: request.problemId,
      languageId: request.languageId,
      sourceCode: request.sourceCode,
    });
  }

  private validateMutableRequest(request: CreateSubmissionRequest): void {
    if (
      Buffer.byteLength(request.sourceCode, 'utf8') >
      this.config.maxSourceCodeBytes
    ) {
      throw new SubmissionCreationException(
        'SUBMISSION_INVALID_REQUEST',
        'The submission request is invalid.',
      );
    }
  }

  private async findExisting(
    ownerUserId: string,
    idempotencyKey: string,
    manager: EntityManager | DataSource = this.dataSource,
  ): Promise<{
    id: string;
    status: SubmissionStatus;
    request_fingerprint: string | null;
  } | null> {
    return manager
      .getRepository(Submission)
      .createQueryBuilder('submission')
      .select([
        'submission.id',
        'submission.status',
        'submission.request_fingerprint',
      ])
      .where('submission.user_id = :ownerUserId', { ownerUserId })
      .andWhere('submission.idempotency_key = :idempotencyKey', {
        idempotencyKey,
      })
      .getOne();
  }

  private resolveExisting(
    existing: {
      id: string;
      status: SubmissionStatus;
      request_fingerprint: string | null;
    },
    fingerprint: string,
  ): CreateSubmissionResult {
    if (existing.request_fingerprint !== fingerprint) {
      throw new SubmissionIdempotencyConflictException();
    }
    return {
      submissionId: existing.id,
      status: existing.status,
      replayed: true,
    };
  }

  private isIdempotencyUniqueViolation(error: unknown): boolean {
    const driverError = this.driverError(error);
    return (
      driverError?.code === '23505' &&
      driverError.constraint === IDEMPOTENCY_UNIQUE_INDEX
    );
  }

  private isRetryableTransactionFailure(error: unknown): boolean {
    return (
      error instanceof SubmissionQuotaSnapshotRetry ||
      RETRYABLE_TRANSACTION_CODES.has(submissionDatabaseCode(error) ?? '')
    );
  }

  private driverError(
    error: unknown,
  ): { code?: string; constraint?: string } | null {
    if (!error || typeof error !== 'object') return null;
    const candidate = error as {
      driverError?: { code?: string; constraint?: string };
    };
    return (
      candidate.driverError ?? (error as { code?: string; constraint?: string })
    );
  }

  private async backoff(attempt: number): Promise<void> {
    const delayMs =
      Math.min(100, 10 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 11);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  private async lockProblem(
    manager: EntityManager,
    problemId: string,
  ): Promise<Problem> {
    const problem = await manager
      .getRepository(Problem)
      .createQueryBuilder('problem')
      .setLock('pessimistic_write')
      .where('problem.id = :problemId', { problemId })
      .getOne();

    if (
      !problem ||
      problem.publication_status !== ProblemPublicationStatus.PUBLISHED
    ) {
      throw new SubmissionCreationException(
        'SUBMISSION_PROBLEM_UNAVAILABLE',
        'The requested problem is not available for submission.',
      );
    }
    if (problem.judge_mode !== ProblemJudgeMode.STDIO) {
      throw new SubmissionCreationException(
        'SUBMISSION_UNSUPPORTED_JUDGE_MODE',
        'The requested problem uses an unsupported judge mode.',
      );
    }
    if (
      problem.output_comparison !== ProblemOutputComparison.EXACT &&
      problem.output_comparison !== ProblemOutputComparison.TRIM_WHITESPACE
    ) {
      throw new SubmissionCreationException(
        'SUBMISSION_UNSUPPORTED_OUTPUT_COMPARISON',
        'The requested problem uses an unsupported output comparison mode.',
      );
    }
    return problem;
  }

  private async lockLanguage(
    manager: EntityManager,
    languageId: number,
  ): Promise<Language> {
    const language = await manager
      .getRepository(Language)
      .createQueryBuilder('language')
      .setLock('pessimistic_read')
      .where('language.id = :languageId', { languageId })
      .andWhere('language.is_enabled = TRUE')
      .getOne();

    if (!language || !SUPPORTED_LANGUAGE_SLUGS.has(language.slug)) {
      throw new SubmissionCreationException(
        'SUBMISSION_LANGUAGE_UNAVAILABLE',
        'The requested language is not available for submission.',
      );
    }
    if (
      !Number.isSafeInteger(language.judge_language_id) ||
      language.judge_language_id < 1 ||
      (this.budgetProfile.languageMappings !== undefined &&
        this.budgetProfile.languageMappings[language.slug] !==
          language.judge_language_id)
    ) {
      throw new SubmissionCreationException(
        'SUBMISSION_LANGUAGE_UNAVAILABLE',
        'The requested language has an invalid provider mapping.',
      );
    }
    return language;
  }

  private async selectTestCases(
    manager: EntityManager,
    problemId: string,
  ): Promise<{ testCases: LockedTestCase[]; snapshotSizeBytes: number }> {
    const aggregate = await manager.query<
      Array<{ test_count: string; snapshot_size_bytes: string }>
    >(
      `SELECT count(*)::text AS test_count,
              COALESCE(sum(octet_length(input) + octet_length(expected_output)), 0)::text
                AS snapshot_size_bytes
       FROM problem_test_cases
       WHERE problem_id = $1
         AND validation_status = $2
         AND removed_at IS NULL`,
      [problemId, TestCaseValidationStatus.APPROVED],
    );
    const testCount = Number(aggregate[0].test_count);
    const snapshotSizeBytes = Number(aggregate[0].snapshot_size_bytes);
    if (testCount === 0) {
      throw new SubmissionCreationException(
        'SUBMISSION_NO_APPROVED_TESTS',
        'The problem has no approved test cases.',
      );
    }
    if (testCount > this.config.maxTestCases) {
      throw new SubmissionCreationException(
        'SUBMISSION_TEST_CASE_LIMIT_EXCEEDED',
        'The problem has too many test cases for submission.',
      );
    }
    if (snapshotSizeBytes > this.config.maxSnapshotBytes) {
      throw new SubmissionCreationException(
        'SUBMISSION_SNAPSHOT_LIMIT_EXCEEDED',
        'The problem test snapshots exceed the submission limit.',
      );
    }

    const rows = await manager.query<LockedTestCase[]>(
      `SELECT id, problem_id, input, expected_output, visibility, sort_order
       FROM problem_test_cases
       WHERE problem_id = $1
         AND validation_status = $2
         AND removed_at IS NULL
       ORDER BY sort_order ASC, id ASC
       FOR SHARE`,
      [problemId, TestCaseValidationStatus.APPROVED],
    );
    if (
      rows.some(
        (row) =>
          !validateExpectedOutput(FINAL_STDOUT_512K_V1, row.expected_output),
      )
    )
      throw new SubmissionCreationException(
        'SUBMISSION_EXPECTED_OUTPUT_INVALID',
        'The problem output configuration is not supported for submission.',
      );
    return { testCases: rows, snapshotSizeBytes };
  }

  private resolveExecutionLimits(problem: Problem): {
    cpuTimeMs: number;
    wallTimeMs: number;
    memoryMb: number;
  } {
    const cpuTimeMs = problem.time_limit_ms;
    const memoryMb = problem.memory_limit_mb;
    const wallTimeMs = deriveSubmissionWallTime(
      cpuTimeMs,
      this.config.minWallTimeMs,
    );

    if (
      !Number.isSafeInteger(cpuTimeMs) ||
      cpuTimeMs < this.config.minCpuTimeMs ||
      cpuTimeMs > this.config.maxCpuTimeMs ||
      !Number.isSafeInteger(wallTimeMs) ||
      wallTimeMs < cpuTimeMs ||
      wallTimeMs > this.config.maxWallTimeMs ||
      !Number.isSafeInteger(memoryMb) ||
      memoryMb < this.config.minMemoryMb ||
      memoryMb > this.config.maxMemoryMb
    ) {
      throw new SubmissionCreationException(
        'SUBMISSION_INVALID_EXECUTION_LIMITS',
        'The problem execution limits are not supported for submission.',
      );
    }
    return { cpuTimeMs, wallTimeMs, memoryMb };
  }

  private hasWellFormedUnicode(value: string): boolean {
    for (let index = 0; index < value.length; index += 1) {
      const codeUnit = value.charCodeAt(index);
      if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
        const next = value.charCodeAt(index + 1);
        if (next < 0xdc00 || next > 0xdfff) return false;
        index += 1;
      } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
        return false;
      }
    }
    return true;
  }
}
