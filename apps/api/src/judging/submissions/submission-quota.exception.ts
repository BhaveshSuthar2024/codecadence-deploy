import {
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { RateLimitCategory } from '../../common/rate-limiting/rate-limit.types.js';

export type SubmissionQuotaLimit = Exclude<RateLimitCategory, 'HOURLY_QUOTA'>;

export class SubmissionQuotaExceededException extends HttpException {
  constructor(
    readonly limit: SubmissionQuotaLimit,
    readonly retryAfterSeconds: number,
  ) {
    super(
      {
        statusCode: 429,
        code: 'SUBMISSION_RATE_LIMITED',
        limit,
        message: 'Submission rate limit exceeded. Please try again later.',
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export class SubmissionQuotaUnavailableException extends ServiceUnavailableException {
  constructor() {
    super({
      code: 'SUBMISSION_CREATION_RETRYABLE',
      message:
        'The submission could not be confirmed. Please retry with the same idempotency key.',
    });
  }
}

export class SubmissionQuotaNotReadyException extends ServiceUnavailableException {
  constructor() {
    super({
      code: 'SUBMISSION_ADMISSION_NOT_READY',
      message:
        'New submission admission is unavailable until quota admission and terminal release are ready.',
    });
  }
}
