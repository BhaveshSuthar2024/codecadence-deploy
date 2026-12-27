export type ExecutionStatus =
  | 'COMPLETED'
  | 'COMPILATION_ERROR'
  | 'TIME_LIMIT_EXCEEDED'
  | 'MEMORY_LIMIT_EXCEEDED'
  | 'RUNTIME_ERROR'
  | 'OUTPUT_LIMIT_EXCEEDED'
  | 'INFRASTRUCTURE_ERROR';

export interface ExecutionProviderError {
  code: string;
  message: string;
  retryable: boolean;
}

export interface ExecutionResult {
  status: ExecutionStatus;
  stdout: string;
  stderr: string;
  compilationOutput: string;
  executionTimeMs: number | null;
  memoryKb: number | null;
  providerSubmissionReference: string;
  providerError: ExecutionProviderError | null;
}

export type ConfirmedExecutionResult = Omit<
  ExecutionResult,
  'providerSubmissionReference' | 'providerError'
>;

const confirmedStatuses: readonly ExecutionStatus[] = [
  'COMPLETED',
  'COMPILATION_ERROR',
  'TIME_LIMIT_EXCEEDED',
  'MEMORY_LIMIT_EXCEEDED',
  'RUNTIME_ERROR',
  'OUTPUT_LIMIT_EXCEEDED',
];

export function isProviderReference(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function assertConfirmedResult(result: ConfirmedExecutionResult): void {
  const boundedText = (value: unknown, max: number) => {
    if (typeof value !== 'string' || value.includes('\0')) return false;
    if (value.length <= max) return true;
    let characters = 0;
    for (const _ of value) if (++characters > max) return false;
    return true;
  };
  const metric = (value: number | null) =>
    value === null ||
    (Number.isInteger(value) && value >= 0 && value <= 2_147_483_647);
  if (
    !confirmedStatuses.includes(result.status) ||
    !boundedText(result.stdout, 1_048_576) ||
    !boundedText(result.stderr, 262_144) ||
    !boundedText(result.compilationOutput, 262_144) ||
    !metric(result.executionTimeMs) ||
    !metric(result.memoryKb)
  ) {
    throw new Error('Provider returned an invalid confirmed execution result.');
  }
}

export class ExecutionInfrastructureError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'ExecutionInfrastructureError';
  }
}
