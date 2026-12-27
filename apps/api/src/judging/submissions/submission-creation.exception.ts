import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';

export type SubmissionCreationErrorCode =
  | 'SUBMISSION_PROCESSING_BUDGET_UNSUPPORTED'
  | 'SUBMISSION_EXPECTED_OUTPUT_INVALID'
  | 'SUBMISSION_INVALID_REQUEST'
  | 'SUBMISSION_PROBLEM_UNAVAILABLE'
  | 'SUBMISSION_UNSUPPORTED_JUDGE_MODE'
  | 'SUBMISSION_UNSUPPORTED_OUTPUT_COMPARISON'
  | 'SUBMISSION_LANGUAGE_UNAVAILABLE'
  | 'SUBMISSION_INVALID_EXECUTION_LIMITS'
  | 'SUBMISSION_NO_APPROVED_TESTS'
  | 'SUBMISSION_TEST_CASE_LIMIT_EXCEEDED'
  | 'SUBMISSION_SNAPSHOT_LIMIT_EXCEEDED'
  | 'SUBMISSION_CREATION_RETRYABLE';

export class SubmissionCreationException extends BadRequestException {
  constructor(code: SubmissionCreationErrorCode, message: string) {
    super({
      statusCode: 400,
      code,
      message,
    });
  }
}

export class SubmissionIdempotencyConflictException extends ConflictException {
  constructor() {
    super({
      statusCode: 409,
      code: 'SUBMISSION_IDEMPOTENCY_CONFLICT',
      message:
        'This idempotency key has already been used for a different submission request.',
    });
  }
}

export class SubmissionCreationRetryableException extends ServiceUnavailableException {
  constructor() {
    super({
      statusCode: 503,
      code: 'SUBMISSION_CREATION_RETRYABLE',
      message:
        'The submission could not be confirmed. Please retry with the same idempotency key.',
    });
  }
}
