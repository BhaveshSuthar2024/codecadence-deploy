import { Controller, Get, UseGuards } from '@nestjs/common';

import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { OnboardingCompleteGuard } from '../auth/guards/onboarding-complete.guard.js';
import { LanguagesService } from './languages.service.js';

@Controller('languages')
@UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
export class LanguagesController {
  constructor(private readonly languagesService: LanguagesService) {}

  @Get()
  list() {
    return this.languagesService.findEnabled();
  }
}
