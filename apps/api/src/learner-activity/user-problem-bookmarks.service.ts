import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { UserProblemBookmark } from './entities/user-problem-bookmark.entity.js';

@Injectable()
export class UserProblemBookmarksService {
  constructor(
    @InjectRepository(UserProblemBookmark)
    private readonly bookmarksRepository: Repository<UserProblemBookmark>,
  ) {}

  findForUser(userId: string): Promise<UserProblemBookmark[]> {
    return this.bookmarksRepository.find({
      where: { user_id: userId },
      order: { created_at: 'DESC' },
    });
  }

  async remove(userId: string, problemId: string): Promise<void> {
    await this.bookmarksRepository.delete({
      user_id: userId,
      problem_id: problemId,
    });
  }
}
