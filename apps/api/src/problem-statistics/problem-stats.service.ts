import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ProblemStat } from './entities/problem-stat.entity.js';

@Injectable()
export class ProblemStatsService {
  constructor(
    @InjectRepository(ProblemStat)
    private readonly statsRepository: Repository<ProblemStat>,
  ) {}

  findForProblem(problemId: string): Promise<ProblemStat | null> {
    return this.statsRepository.findOne({ where: { problem_id: problemId } });
  }
}
