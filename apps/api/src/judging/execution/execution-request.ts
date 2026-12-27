export interface ExecutionRequest {
  languageId: number;
  sourceCode: string;
  stdin: string;
  cpuTimeLimitSeconds: number;
  wallTimeLimitSeconds: number;
  memoryLimitKb: number;
}

export class ExecutionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExecutionValidationError';
  }
}

export function assertExecutionRequest(
  value: unknown,
): asserts value is ExecutionRequest {
  if (!value || typeof value !== 'object') {
    throw new ExecutionValidationError('Execution request must be an object.');
  }

  const request = value as Record<string, unknown>;

  if (
    !Number.isSafeInteger(request.languageId) ||
    Number(request.languageId) < 1
  ) {
    throw new ExecutionValidationError(
      'languageId must be a positive integer.',
    );
  }

  if (
    typeof request.sourceCode !== 'string' ||
    request.sourceCode.length === 0 ||
    Buffer.byteLength(request.sourceCode, 'utf8') > 256_000
  ) {
    throw new ExecutionValidationError(
      'sourceCode must contain between 1 and 256000 UTF-8 bytes.',
    );
  }

  if (
    typeof request.stdin !== 'string' ||
    Buffer.byteLength(request.stdin, 'utf8') > 256_000
  ) {
    throw new ExecutionValidationError(
      'stdin must be a string of at most 256000 UTF-8 bytes.',
    );
  }

  const cpuTimeLimitSeconds = Number(request.cpuTimeLimitSeconds);
  const wallTimeLimitSeconds = Number(request.wallTimeLimitSeconds);
  const memoryLimitKb = Number(request.memoryLimitKb);

  if (
    !Number.isFinite(cpuTimeLimitSeconds) ||
    cpuTimeLimitSeconds < 0.1 ||
    cpuTimeLimitSeconds > 5
  ) {
    throw new ExecutionValidationError(
      'cpuTimeLimitSeconds must be between 0.1 and 5.',
    );
  }

  if (
    !Number.isFinite(wallTimeLimitSeconds) ||
    wallTimeLimitSeconds < 1 ||
    wallTimeLimitSeconds > 10 ||
    wallTimeLimitSeconds < cpuTimeLimitSeconds
  ) {
    throw new ExecutionValidationError(
      'wallTimeLimitSeconds must be between cpuTimeLimitSeconds and 10.',
    );
  }

  if (
    !Number.isInteger(memoryLimitKb) ||
    memoryLimitKb < 65_536 ||
    memoryLimitKb > 262_144
  ) {
    throw new ExecutionValidationError(
      'memoryLimitKb must be between 65536 and 262144.',
    );
  }
}
