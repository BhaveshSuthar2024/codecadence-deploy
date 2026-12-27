import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { SubmissionTestResult } from './entities/submission-test-result.entity.js';

@Injectable()
export class SubmissionTestResultsService {
  constructor(
    @InjectRepository(SubmissionTestResult)
    private readonly resultsRepository: Repository<SubmissionTestResult>,
  ) {}

  findForSubmission(submissionId: string): Promise<SubmissionTestResult[]> {
    return this.resultsRepository.find({
      where: { submission_id: submissionId },
      order: { ordinal: 'ASC' },
    });
  }
}
