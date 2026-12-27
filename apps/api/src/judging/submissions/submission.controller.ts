import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Header,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
  BadRequestException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { SessionAuthGuard } from '../../auth/guards/session-auth.guard.js';
import { OnboardingCompleteGuard } from '../../auth/guards/onboarding-complete.guard.js';
import { CsrfGuard } from '../../auth/guards/csrf.guard.js';
import type { AuthenticatedUser } from '../../auth/interfaces/authenticated-request.interface.js';
import {
  CreateSubmissionDto,
  SubmissionDetailQueryDto,
  SubmissionHistoryQueryDto,
} from './dto/submission-request.dto.js';
import { SubmissionCreationService } from './submission-creation.service.js';
import { SubmissionApiService } from './submission-api.service.js';
import { SubmissionQuotaExceededException } from './submission-quota.exception.js';

@Controller('submissions')
@UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
export class SubmissionController {
  constructor(
    private readonly creation: SubmissionCreationService,
    private readonly reads: SubmissionApiService,
  ) {}
  @Post()
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(CsrfGuard)
  async create(
    @Body() dto: CreateSubmissionDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (
      !key ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        key,
      )
    )
      throw new BadRequestException({
        code: 'SUBMISSION_INVALID_REQUEST',
        message: 'A valid UUID Idempotency-Key header is required.',
      });
    try {
      const result = await this.creation.create({
        ownerUserId: user.id,
        problemId: dto.problemId,
        languageId: dto.languageId,
        sourceCode: dto.sourceCode,
        idempotencyKey: key,
      });
      response.status(result.replayed ? HttpStatus.OK : HttpStatus.ACCEPTED);
      return {
        submissionId: result.submissionId,
        status: result.status,
        replayed: result.replayed,
      };
    } catch (error) {
      if (error instanceof SubmissionQuotaExceededException)
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException({
        code: 'SUBMISSION_CREATION_RETRYABLE',
        message:
          'The submission could not be confirmed. Please retry with the same idempotency key.',
      });
    }
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  history(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: SubmissionHistoryQueryDto,
  ) {
    return this.reads.history(user.id, query);
  }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SubmissionDetailQueryDto,
  ) {
    return this.reads.detail(user.id, id, query.includeSource === 'true');
  }
}
@Controller('problems/:problemId/submissions')
@UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
export class ProblemSubmissionController {
  constructor(private readonly reads: SubmissionApiService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  history(
    @CurrentUser() user: AuthenticatedUser,
    @Param('problemId', ParseUUIDPipe) problemId: string,
    @Query() query: SubmissionHistoryQueryDto,
  ) {
    return this.reads.history(user.id, query, problemId);
  }
}
