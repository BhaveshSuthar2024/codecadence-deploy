import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { Submission } from './entities/submission.entity.js';

@Injectable()
export class SubmissionsService {
  constructor(
    @InjectRepository(Submission)
    private readonly submissionsRepository: Repository<Submission>,
  ) {}

  findForUser(userId: string, take = 50): Promise<Submission[]> {
    const limit = Number.isFinite(take)
      ? Math.min(Math.max(Math.trunc(take), 1), 100)
      : 50;

    return this.submissionsRepository.find({
      where: { user_id: userId },
      order: { created_at: 'DESC' },
      take: limit,
    });
  }
}
