import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { UserProblemBookmark } from './entities/user-problem-bookmark.entity.js';
import { UserProblemProgress } from './entities/user-problem-progress.entity.js';
import { UserProblemBookmarksService } from './user-problem-bookmarks.service.js';
import { UserProblemProgressService } from './user-problem-progress.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserProblemProgress, UserProblemBookmark]),
  ],
  providers: [UserProblemProgressService, UserProblemBookmarksService],
  exports: [UserProblemProgressService, UserProblemBookmarksService],
})
export class LearnerActivityModule {}
