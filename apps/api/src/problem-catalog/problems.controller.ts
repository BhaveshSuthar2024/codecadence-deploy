import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { CsrfGuard } from '../auth/guards/csrf.guard.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { OnboardingCompleteGuard } from '../auth/guards/onboarding-complete.guard.js';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface.js';
import { ProblemsQueryDto } from './dto/problems-query.dto.js';
import { SetProblemBookmarkDto } from './dto/set-problem-bookmark.dto.js';
import { ProblemsService } from './problems.service.js';
import { ProblemCodeTemplatesService } from './problem-code-templates.service.js';

@Controller('problems')
export class ProblemsController {
  constructor(
    private readonly problemsService: ProblemsService,
    private readonly problemCodeTemplatesService: ProblemCodeTemplatesService,
  ) {}

  @Get()
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  list(
    @Query() query: ProblemsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.problemsService.listPublished(query, user.id);
  }

  @Get('random')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  random(
    @Query() query: ProblemsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.problemsService.findRandomPublished(query, user.id);
  }

  @Get(':slug/code-templates')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  getCodeTemplates(@Param('slug') slug: string) {
    return this.problemCodeTemplatesService.findForPublishedProblem(slug);
  }

  @Get(':slug')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  getBySlug(@Param('slug') slug: string) {
    return this.problemsService.getPublishedWorkspaceProblem(slug);
  }

  @Post(':id/bookmark')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard, CsrfGuard)
  setBookmark(
    @Param('id', ParseUUIDPipe) problemId: string,
    @Body() dto: SetProblemBookmarkDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.problemsService.setBookmark(
      user.id,
      problemId,
      dto.isBookmarked,
    );
  }
}
