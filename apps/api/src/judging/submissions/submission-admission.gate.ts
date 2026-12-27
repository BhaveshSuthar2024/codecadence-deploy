import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  ProtectedRuntimeService,
  assertRuntimePermission,
} from '../../config/protected-runtime.service.js';

import {
  SUBMISSION_CONFIG,
  type SubmissionConfig,
} from './submission.config.js';
import { SubmissionAdmissionDisabledException } from './submission-admission.exception.js';

@Injectable()
export class SubmissionAdmissionGate {
  constructor(
    @Inject(SUBMISSION_CONFIG)
    private readonly config: SubmissionConfig,
    @Optional() private readonly runtime?: ProtectedRuntimeService,
  ) {}

  isEnabled(): boolean {
    return (
      this.config.admissionEnabled &&
      (!this.runtime || this.runtime.can('SUBMIT_ADMIT'))
    );
  }

  assertNewSubmissionAllowed(): void {
    assertRuntimePermission(this.runtime, 'SUBMIT_ADMIT');
    if (!this.config.admissionEnabled) {
      throw new SubmissionAdmissionDisabledException();
    }
  }
}
