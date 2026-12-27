import { HttpStatus, ServiceUnavailableException } from '@nestjs/common';

export class SubmissionAdmissionDisabledException extends ServiceUnavailableException {
  constructor() {
    super(
      {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'SUBMISSION_ADMISSION_DISABLED',
        message: 'Code submission is temporarily unavailable.',
      },
      'SUBMISSION_ADMISSION_DISABLED',
    );
  }
}
