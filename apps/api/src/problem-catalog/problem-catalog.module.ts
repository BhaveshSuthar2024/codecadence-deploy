import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Language } from './entities/language.entity.js';
import { ProblemCodeTemplate } from './entities/problem-code-template.entity.js';
import { Problem } from './entities/problem.entity.js';
import { ProblemTagMapping } from './entities/problem-tag-mapping.entity.js';
import { ProblemTag } from './entities/problem-tag.entity.js';
import { UserProblemBookmark } from '../learner-activity/entities/user-problem-bookmark.entity.js';
import { UserProblemProgress } from '../learner-activity/entities/user-problem-progress.entity.js';
import { ProblemStat } from '../problem-statistics/entities/problem-stat.entity.js';
import { LanguagesService } from './languages.service.js';
import { ProblemCodeTemplatesService } from './problem-code-templates.service.js';
import { ProblemTagsService } from './problem-tags.service.js';
import { ProblemsService } from './problems.service.js';
import { ProblemsController } from './problems.controller.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { CsrfGuard } from '../auth/guards/csrf.guard.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { OnboardingCompleteGuard } from '../auth/guards/onboarding-complete.guard.js';
import { ProblemAssessmentModule } from '../problem-assessment/problem-assessment.module.js';
import { LanguagesController } from './languages.controller.js';

@Module({
  imports: [
    SessionsModule,
    ProblemAssessmentModule,
    TypeOrmModule.forFeature([
      Problem,
      Language,
      ProblemTag,
      ProblemTagMapping,
      ProblemCodeTemplate,
      UserProblemBookmark,
      UserProblemProgress,
      ProblemStat,
    ]),
  ],
  controllers: [ProblemsController, LanguagesController],
  providers: [
    ProblemsService,
    SessionAuthGuard,
    OnboardingCompleteGuard,
    CsrfGuard,
    LanguagesService,
    ProblemTagsService,
    ProblemCodeTemplatesService,
  ],
  exports: [
    ProblemsService,
    LanguagesService,
    ProblemTagsService,
    ProblemCodeTemplatesService,
  ],
})
export class ProblemCatalogModule {}
