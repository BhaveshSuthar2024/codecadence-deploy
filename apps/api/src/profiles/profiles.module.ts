import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Profile } from './entities/profile.entity.js';
import { ProfilesService } from './profiles.service.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { OnboardingCompleteGuard } from '../auth/guards/onboarding-complete.guard.js';
import { CsrfGuard } from '../auth/guards/csrf.guard.js';
import { ProfileApiService } from './profile-api.service.js';
import {
  ProfileDevelopmentGuard,
  ProfilesController,
} from './profiles.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([Profile]), SessionsModule],
  controllers: [ProfilesController],
  providers: [
    ProfilesService,
    ProfileApiService,
    ProfileDevelopmentGuard,
    SessionAuthGuard,
    OnboardingCompleteGuard,
    CsrfGuard,
  ],
  exports: [ProfilesService],
})
export class ProfilesModule {}
