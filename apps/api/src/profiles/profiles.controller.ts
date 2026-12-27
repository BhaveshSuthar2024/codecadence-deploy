import {
  Body,
  CanActivate,
  Controller,
  Get,
  Header,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { CsrfGuard } from '../auth/guards/csrf.guard.js';
import { OnboardingCompleteGuard } from '../auth/guards/onboarding-complete.guard.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface.js';
import {
  ProfileActivityQueryDto,
  ProfileSubmissionQueryDto,
  UpdateProfileDto,
} from './dto/profile-request.dto.js';
import { ProfileApiService } from './profile-api.service.js';

// Public username-based V1 routes remain development-only. Authenticated owner
// routes use their existing session, onboarding and mutation CSRF guards.
@Injectable()
export class ProfileDevelopmentGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}
  canActivate(): boolean {
    if (this.config.get<string>('NODE_ENV') !== 'development')
      throw new NotFoundException('Profile not found.');
    return true;
  }
}

@Controller('profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfileApiService) {}

  // Registration requires 3-30 characters, making the two-character `me` reserved by construction.
  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  owner(@CurrentUser() user: AuthenticatedUser) {
    return this.profiles.owner(user.id);
  }

  @Patch('me')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard, CsrfGuard)
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.profiles.update(user.id, dto);
  }

  @Get('me/summary')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  ownerSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.profiles.ownerSummary(user.id);
  }

  @Get('me/activity')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  ownerActivity(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ProfileActivityQueryDto,
  ) {
    return this.profiles.ownerActivity(user.id, query);
  }

  @Get('me/submissions')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionAuthGuard, OnboardingCompleteGuard)
  ownerSubmissions(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ProfileSubmissionQueryDto,
  ) {
    return this.profiles.ownerSubmissions(user.id, query);
  }

  // No optional-session guard: an invalid cookie must not block anonymous reads.
  @Get(':username')
  @Header('Cache-Control', 'no-store')
  @UseGuards(ProfileDevelopmentGuard)
  summary(@Param('username') username: string) {
    return this.profiles.summary(username);
  }

  @Get(':username/activity')
  @Header('Cache-Control', 'no-store')
  @UseGuards(ProfileDevelopmentGuard)
  activity(
    @Param('username') username: string,
    @Query() query: ProfileActivityQueryDto,
  ) {
    return this.profiles.activity(username, query);
  }

  @Get(':username/submissions')
  @Header('Cache-Control', 'no-store')
  @UseGuards(ProfileDevelopmentGuard)
  submissions(
    @Param('username') username: string,
    @Query() query: ProfileSubmissionQueryDto,
  ) {
    return this.profiles.submissions(username, query);
  }
}
