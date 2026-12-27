import { ConflictException, ServiceUnavailableException } from '@nestjs/common';

export class SubmissionQueueConflictException extends ConflictException {
  constructor(submissionId: string) {
    super({
      statusCode: 409,
      code: 'SUBMISSION_QUEUE_JOB_CONFLICT',
      message: `The retained submission job identity is incompatible for ${submissionId}.`,
    });
  }
}

export class SubmissionQueueInfrastructureException extends ServiceUnavailableException {
  constructor(submissionId: string) {
    super({
      statusCode: 503,
      code: 'SUBMISSION_QUEUE_UNAVAILABLE',
      message: `The submission queue is unavailable for ${submissionId}.`,
    });
  }
}

export class SubmissionQueueAmbiguousException extends ServiceUnavailableException {
  constructor(submissionId: string) {
    super({
      statusCode: 503,
      code: 'SUBMISSION_QUEUE_ENQUEUE_AMBIGUOUS',
      message: `The submission queue enqueue outcome is uncertain for ${submissionId}.`,
    });
  }
}
