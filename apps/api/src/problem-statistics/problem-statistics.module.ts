import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ProblemStat } from './entities/problem-stat.entity.js';
import { ProblemStatsService } from './problem-stats.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([ProblemStat])],
  providers: [ProblemStatsService],
  exports: [ProblemStatsService],
})
export class ProblemStatisticsModule {}
