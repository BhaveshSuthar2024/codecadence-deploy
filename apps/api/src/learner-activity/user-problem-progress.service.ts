import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { UserProblemProgress } from './entities/user-problem-progress.entity.js';

@Injectable()
export class UserProblemProgressService {
  constructor(
    @InjectRepository(UserProblemProgress)
    private readonly progressRepository: Repository<UserProblemProgress>,
  ) {}

  findForUser(userId: string): Promise<UserProblemProgress[]> {
    return this.progressRepository.find({
      where: { user_id: userId },
      order: { last_attempted_at: 'DESC' },
    });
  }

  findForUserAndProblem(
    userId: string,
    problemId: string,
  ): Promise<UserProblemProgress | null> {
    return this.progressRepository.findOne({
      where: { user_id: userId, problem_id: problemId },
    });
  }
}
