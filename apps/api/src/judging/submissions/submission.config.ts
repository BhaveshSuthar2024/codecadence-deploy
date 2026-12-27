import type { EnvironmentVariables } from '../../config/env.validation.js';

export const SUBMISSION_CONFIG = Symbol('SUBMISSION_CONFIG');

interface SubmissionConfigSource {
  getOrThrow<T = unknown>(propertyPath: string): T;
}

export interface SubmissionConfig {
  readonly admissionEnabled: boolean;
  readonly maxSourceCodeBytes: number;
  readonly maxTestCases: number;
  readonly maxSnapshotBytes: number;
  readonly maxProcessingDurationMs: number;
  readonly minCpuTimeMs: number;
  readonly maxCpuTimeMs: number;
  readonly minWallTimeMs: number;
  readonly maxWallTimeMs: number;
  readonly minMemoryMb: number;
  readonly maxMemoryMb: number;
  readonly judgeMode: 'STDIO';
}

export function createSubmissionConfig(
  configService: SubmissionConfigSource,
): SubmissionConfig {
  return {
    admissionEnabled: configService.getOrThrow<boolean>(
      'SUBMISSION_ADMISSION_ENABLED',
    ),
    maxSourceCodeBytes: configService.getOrThrow<number>(
      'SUBMISSION_MAX_SOURCE_CODE_BYTES',
    ),
    maxTestCases: configService.getOrThrow<number>('SUBMISSION_MAX_TEST_CASES'),
    maxSnapshotBytes: configService.getOrThrow<number>(
      'SUBMISSION_MAX_SNAPSHOT_BYTES',
    ),
    maxProcessingDurationMs: configService.getOrThrow<number>(
      'SUBMISSION_MAX_PROCESSING_DURATION_MS',
    ),
    minCpuTimeMs: configService.getOrThrow<number>(
      'SUBMISSION_MIN_CPU_TIME_MS',
    ),
    maxCpuTimeMs: configService.getOrThrow<number>(
      'SUBMISSION_MAX_CPU_TIME_MS',
    ),
    minWallTimeMs: configService.getOrThrow<number>(
      'SUBMISSION_MIN_WALL_TIME_MS',
    ),
    maxWallTimeMs: configService.getOrThrow<number>(
      'SUBMISSION_MAX_WALL_TIME_MS',
    ),
    minMemoryMb: configService.getOrThrow<number>('SUBMISSION_MIN_MEMORY_MB'),
    maxMemoryMb: configService.getOrThrow<number>('SUBMISSION_MAX_MEMORY_MB'),
    judgeMode: 'STDIO',
  };
}

export function createSubmissionConfigFromEnvironment(
  environment: Pick<
    EnvironmentVariables,
    | 'SUBMISSION_ADMISSION_ENABLED'
    | 'SUBMISSION_MAX_SOURCE_CODE_BYTES'
    | 'SUBMISSION_MAX_TEST_CASES'
    | 'SUBMISSION_MAX_SNAPSHOT_BYTES'
    | 'SUBMISSION_MAX_PROCESSING_DURATION_MS'
    | 'SUBMISSION_MIN_CPU_TIME_MS'
    | 'SUBMISSION_MAX_CPU_TIME_MS'
    | 'SUBMISSION_MIN_WALL_TIME_MS'
    | 'SUBMISSION_MAX_WALL_TIME_MS'
    | 'SUBMISSION_MIN_MEMORY_MB'
    | 'SUBMISSION_MAX_MEMORY_MB'
  >,
): SubmissionConfig {
  return {
    admissionEnabled: environment.SUBMISSION_ADMISSION_ENABLED,
    maxSourceCodeBytes: environment.SUBMISSION_MAX_SOURCE_CODE_BYTES,
    maxTestCases: environment.SUBMISSION_MAX_TEST_CASES,
    maxSnapshotBytes: environment.SUBMISSION_MAX_SNAPSHOT_BYTES,
    maxProcessingDurationMs: environment.SUBMISSION_MAX_PROCESSING_DURATION_MS,
    minCpuTimeMs: environment.SUBMISSION_MIN_CPU_TIME_MS,
    maxCpuTimeMs: environment.SUBMISSION_MAX_CPU_TIME_MS,
    minWallTimeMs: environment.SUBMISSION_MIN_WALL_TIME_MS,
    maxWallTimeMs: environment.SUBMISSION_MAX_WALL_TIME_MS,
    minMemoryMb: environment.SUBMISSION_MIN_MEMORY_MB,
    maxMemoryMb: environment.SUBMISSION_MAX_MEMORY_MB,
    judgeMode: 'STDIO',
  };
}
