import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';

import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { CsrfGuard } from '../../auth/guards/csrf.guard.js';
import { OnboardingCompleteGuard } from '../../auth/guards/onboarding-complete.guard.js';
import { SessionAuthGuard } from '../../auth/guards/session-auth.guard.js';
import type { AuthenticatedUser } from '../../auth/interfaces/authenticated-request.interface.js';
import { RateLimitExceededException } from '../../common/rate-limiting/rate-limit.exception.js';
import { RunCodeDto } from './dto/run-code.dto.js';
import { ExecutionService } from './execution.service.js';

@Controller('executions')
export class ExecutionController {
  constructor(private readonly executionService: ExecutionService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard, CsrfGuard)
  async start(
    @Body() dto: RunCodeDto,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Res({ passthrough: true }) response?: Response,
  ) {
    try {
      return await this.executionService.start(dto, user.id, idempotencyKey);
    } catch (error) {
      if (response && error instanceof RateLimitExceededException) {
        const body = error.getResponse() as { retryAfterSeconds: number };
        response.setHeader('Retry-After', String(body.retryAfterSeconds));
      }
      throw error;
    }
  }

  @Get(':executionId')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  get(
    @Param('executionId', ParseUUIDPipe) executionId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.executionService.get(executionId, user.id);
  }
}
