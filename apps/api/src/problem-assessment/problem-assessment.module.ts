import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ProblemTestCase } from './entities/problem-test-case.entity.js';
import { ProblemTestCasesService } from './problem-test-cases.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([ProblemTestCase])],
  providers: [ProblemTestCasesService],
  exports: [ProblemTestCasesService],
})
export class ProblemAssessmentModule {}
