import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';

import {
  ProblemTestCase,
  TestCaseValidationStatus,
  TestCaseVisibility,
} from './entities/problem-test-case.entity.js';

@Injectable()
export class ProblemTestCasesService {
  constructor(
    @InjectRepository(ProblemTestCase)
    private readonly testCasesRepository: Repository<ProblemTestCase>,
  ) {}

  findVisibleSamples(problemId: string) {
    return this.testCasesRepository.find({
      select: {
        id: true,
        problem_id: true,
        input: true,
        expected_output: true,
        visibility: true,
        sort_order: true,
        explanation: true,
        image_key: true,
      },
      where: {
        problem_id: problemId,
        visibility: TestCaseVisibility.SAMPLE,
        validation_status: TestCaseValidationStatus.APPROVED,
        removed_at: IsNull(),
      },
      order: { sort_order: 'ASC' },
    });
  }

  findApprovedForJudging(problemId: string): Promise<ProblemTestCase[]> {
    return this.testCasesRepository.find({
      where: {
        problem_id: problemId,
        validation_status: TestCaseValidationStatus.APPROVED,
        removed_at: IsNull(),
      },
      order: { sort_order: 'ASC', id: 'ASC' },
    });
  }
}
