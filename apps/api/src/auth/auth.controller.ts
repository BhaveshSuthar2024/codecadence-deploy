import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Patch,
  Req,
  Res,
  Delete,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import type { Request, Response } from 'express';
import { LoginDto } from './dto/login.dto.js';
import { AuthService } from './auth.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { Get, UseGuards } from '@nestjs/common';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import type { AuthenticatedUser } from './interfaces/authenticated-request.interface.js';
import { CsrfGuard } from './guards/csrf.guard.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { GoogleAuthDto } from './dto/google-auth.dto.js';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto.js';
import {
  getSessionCookieName,
  getSessionCookieOptions,
} from './session-cookie.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto);
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  async resendVerificationEmail(@Body() dto: ResendVerificationDto) {
    return this.authService.resendVerificationEmail(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(dto, {
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    });

    response.cookie(getSessionCookieName(), result.sessionToken, {
      ...getSessionCookieOptions(),
      expires: result.expiresAt,
    });

    return {
      message: 'Login successful.',
      user: result.user,
    };
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  getCurrentUser(@CurrentUser() user: AuthenticatedUser) {
    return {
      user: {
        id: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
        onboardingCompleted: user.onboardingCompleted,
        profile: user.profile,
      },
    };
  }

  @Patch('onboarding')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  completeOnboarding(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CompleteOnboardingDto,
  ) {
    return this.authService.completeOnboarding(user, dto);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.logout(user, {
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    });

    response.clearCookie(
      getSessionCookieName(),
      getSessionCookieOptions(),
    );

    return result;
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.logoutAll(user, {
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    });

    response.clearCookie(
      getSessionCookieName(),
      getSessionCookieOptions(),
    );

    return result;
  }

  @Get('sessions')
  @UseGuards(SessionAuthGuard)
  async getSessions(@CurrentUser() user: AuthenticatedUser) {
    const sessions = await this.authService.getActiveSessions(user.id);

    return {
      sessions: sessions.map((session) => ({
        id: session.id,
        isCurrent: session.id === user.sessionId,
        ipAddress: session.ip_address,
        userAgent: session.user_agent,
        createdAt: session.created_at,
        lastActiveAt: session.last_seen_at,
        expiresAt: session.expires_at,
      })),
    };
  }

  @Delete('sessions/:sessionId')
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() request: Request,
  ) {
    return this.authService.revokeSession(user, sessionId, {
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    });
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  async googleLogin(
    @Body() dto: GoogleAuthDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.googleLogin(dto, {
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    });

    response.cookie(getSessionCookieName(), result.sessionToken, {
      ...getSessionCookieOptions(),
      expires: result.expiresAt,
    });

    return {
      message: 'Google sign-in successful.',
      user: result.user,
    };
  }
}
