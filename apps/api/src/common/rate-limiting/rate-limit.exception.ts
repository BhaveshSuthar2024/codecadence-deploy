import {
  ConflictException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';

import type { RateLimitCategory } from './rate-limit.types.js';

export class RateLimitExceededException extends HttpException {
  constructor(category: RateLimitCategory, retryAfterSeconds: number) {
    super({
      statusCode: 429,
      code: 'EXECUTION_RATE_LIMITED',
      limit: category,
      message:
        category === 'COOLDOWN'
          ? 'Please wait before running code again.'
          : 'Execution rate limit exceeded. Please try again later.',
      retryAfterSeconds,
    }, HttpStatus.TOO_MANY_REQUESTS);
  }
}

export class RateLimitUnavailableException extends ServiceUnavailableException {
  constructor() {
    super('Execution availability is temporarily limited. Please try again.');
  }
}

export class RateLimitReservationConflictException extends ConflictException {
  constructor() {
    super('The execution reservation could not be created. Please try again.');
  }
}
