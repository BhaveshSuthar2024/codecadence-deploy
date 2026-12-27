import {
  ConflictException,
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';

import { UsersService } from '../users/users.service.js';
import { ProfilesService } from '../profiles/profiles.service.js';
import { CredentialsService } from '../credentials/credentials.service.js';
import { PasswordService } from '../credentials/password.service.js';
import { TokensService } from '../tokens/tokens.service.js';
import { AuthTokenType } from '../tokens/entities/auth-token.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import { UserStatus } from '../users/entities/user.entity.js';
import { SessionsService } from '../sessions/sessions.service.js';
import {
  generateSecureToken,
  hashToken,
} from '../common/security/token.util.js';
import { LoginDto } from './dto/login.dto.js';
import type { AuthenticatedUser } from './interfaces/authenticated-request.interface.js';
import { AuthEventType } from '../audit/entities/auth-event.entity.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { GoogleIdentityService } from './google-identity.service.js';
import { IdentitiesService } from '../identities/identities.service.js';
import { AuthProvider } from '../identities/entities/auth-identity.entity.js';
import { randomBytes } from 'node:crypto';

import { GoogleAuthDto } from './dto/google-auth.dto.js';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly profilesService: ProfilesService,
    private readonly credentialsService: CredentialsService,
    private readonly passwordService: PasswordService,
    private readonly tokensService: TokensService,
    private readonly auditService: AuditService,
    private readonly mailService: MailService,
    private readonly sessionsService: SessionsService,
    private readonly googleIdentityService: GoogleIdentityService,
    private readonly identitiesService: IdentitiesService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const username = dto.username.trim().toLowerCase();
    const displayName = dto.displayName.trim();

    const passwordHash = await this.passwordService.hash(dto.password);

    const { rawToken, tokenHash } = generateSecureToken();

    const now = new Date();
    const verificationExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const termsVersion = this.configService.getOrThrow<string>('TERMS_VERSION');

    const privacyVersion =
      this.configService.getOrThrow<string>('PRIVACY_VERSION');

    let user;

    try {
      user = await this.dataSource.transaction(async (manager) => {
        const createdUser = await this.usersService.create(manager, {
          email,
          terms_accepted_at: now,
          terms_version: termsVersion,
          privacy_accepted_at: now,
          privacy_version: privacyVersion,
        });

        await this.profilesService.create(manager, {
          user_id: createdUser.id,
          username,
          display_name: displayName,
        });

        await this.credentialsService.create(manager, {
          user_id: createdUser.id,
          password_hash: passwordHash,
        });

        await this.tokensService.create(manager, {
          user_id: createdUser.id,
          token_hash: tokenHash,
          type: AuthTokenType.EMAIL_VERIFICATION,
          expires_at: verificationExpiresAt,
          email,
        });

        await this.auditService.record(manager, {
          user_id: createdUser.id,
          event_type: AuthEventType.REGISTERED,
        });

        return createdUser;
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (
          error as QueryFailedError & {
            driverError?: { code?: string };
          }
        ).driverError?.code === '23505'
      ) {
        throw new ConflictException(
          'An account with this email or username already exists',
        );
      }

      throw error;
    }

    // The database transaction has committed at this point.
    // Email failure must not undo the account creation.
    try {
      await this.mailService.sendVerificationEmail(email, rawToken);
    } catch (error) {
      this.logger.error(
        `Verification email delivery failed for user ${user.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    return {
      message:
        'Registration successful. Please check your email to verify your account.',
      user: {
        id: user.id,
        email: user.email,
        emailVerified: false,
        onboardingCompleted: false,
        profile: {
          username,
          displayName,
          avatarUrl: null,
          bio: null,
        },
      },
    };
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const tokenHash = hashToken(dto.token);
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      const token = await this.tokensService.consumeEmailVerification(
        manager,
        tokenHash,
        now,
      );

      if (!token) {
        throw new BadRequestException('Invalid or expired verification link.');
      }

      await this.usersService.markEmailVerified(manager, token.user_id, now);

      await this.auditService.record(manager, {
        user_id: token.user_id,
        event_type: AuthEventType.EMAIL_VERIFIED,
      });
    });

    return {
      message: 'Email verified successfully.',
    };
  }

  async resendVerificationEmail(dto: ResendVerificationDto) {
    const email = dto.email.trim().toLowerCase();
    const now = new Date();

    const result = await this.dataSource.transaction(async (manager) => {
      const user = await this.usersService.findByEmailForUpdate(manager, email);

      // Use the same response whether the account exists or not.
      if (!user || user.email_verified_at) {
        return null;
      }

      // Invalidate the previous active token, including expired tokens.
      await this.tokensService.invalidateActiveEmailVerificationTokens(
        manager,
        user.id,
        now,
      );

      const { rawToken, tokenHash } = generateSecureToken();

      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      await this.tokensService.create(manager, {
        user_id: user.id,
        token_hash: tokenHash,
        type: AuthTokenType.EMAIL_VERIFICATION,
        expires_at: expiresAt,
        email: user.email,
      });

      return {
        userId: user.id,
        email: user.email,
        rawToken,
      };
    });

    // Send email only after the transaction commits.
    if (result) {
      try {
        await this.mailService.sendVerificationEmail(
          result.email,
          result.rawToken,
        );
      } catch (error) {
        this.logger.error(
          `Verification email delivery failed for user ${result.userId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    return {
      message:
        'If an account requires verification, a verification email will be sent.',
    };
  }

  async login(
    dto: LoginDto,
    context: {
      ipAddress: string | null;
      userAgent: string | null;
    },
  ) {
    const email = dto.email.trim().toLowerCase();

    const { rawToken, tokenHash } = generateSecureToken();

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const result = await this.dataSource.transaction(async (manager) => {
      const user = await this.usersService.findForLogin(manager, email);

      // Account does not exist.
      if (!user) {
        await this.passwordService.verifyDummy(dto.password);

        throw new UnauthorizedException('Invalid email or password.');
      }

      // Account exists, but has no password credential.
      if (!user.password_credential) {
        throw new ConflictException(
          'This account uses Google sign-in. Please continue with Google.',
        );
      }

      const isPasswordValid = await this.passwordService.verify(
        user.password_credential.password_hash,
        dto.password,
      );

      if (!isPasswordValid) {
        throw new UnauthorizedException('Invalid email or password.');
      }

      if (user.status !== UserStatus.ACTIVE) {
        throw new ForbiddenException('This account is not available.');
      }

      if (!user.email_verified_at) {
        throw new ForbiddenException(
          'Please verify your email before logging in.',
        );
      }

      await this.sessionsService.create(manager, {
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
        ip_address: context.ipAddress,
        user_agent: context.userAgent,
      });

      await this.auditService.record(manager, {
        user_id: user.id,
        event_type: AuthEventType.LOGIN_SUCCESS,
        ip_address: context.ipAddress,
        user_agent: context.userAgent,
      });

      return {
        id: user.id,
        email: user.email,
        emailVerified: true,
        onboardingCompleted: Boolean(user.profile?.onboarding_completed_at),
        profile: {
          username: user.profile?.username ?? null,
          displayName: user.profile?.display_name ?? null,
          avatarUrl: user.profile?.avatar_url ?? null,
          bio: user.profile?.bio ?? null,
        },
      };
    });

    return {
      user: result,
      sessionToken: rawToken,
      expiresAt,
    };
  }

  async googleLogin(
    dto: GoogleAuthDto,
    context: {
      ipAddress: string | null;
      userAgent: string | null;
    },
  ) {
    // Verify Google's signed ID token before touching the database.
    const googleUser = await this.googleIdentityService.verifyIdToken(
      dto.idToken,
    );

    const now = new Date();
    const { rawToken, tokenHash } = generateSecureToken();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const termsVersion = this.configService.getOrThrow<string>('TERMS_VERSION');

    const privacyVersion =
      this.configService.getOrThrow<string>('PRIVACY_VERSION');

    try {
      const result = await this.dataSource.transaction(async (manager) => {
        // 1. Check whether this exact Google identity already exists.
        const identity = await this.identitiesService.findByProviderUserId(
          manager,
          AuthProvider.GOOGLE,
          googleUser.googleId,
        );

        let user;
        let profile: {
          username: string | null;
          displayName: string | null;
          avatarUrl: string | null;
          bio: string | null;
        } | null = null;
        let onboardingCompleted = false;

        if (identity) {
          // Existing Google user.
          user = identity.user;
          profile = {
            username: user.profile?.username ?? null,
            displayName: user.profile?.display_name ?? null,
            avatarUrl: user.profile?.avatar_url ?? null,
            bio: user.profile?.bio ?? null,
          };
          onboardingCompleted = Boolean(
            user.profile?.onboarding_completed_at,
          );

          if (user.status !== UserStatus.ACTIVE) {
            throw new ForbiddenException('This account is not available.');
          }

          if (!user.email_verified_at) {
            throw new ForbiddenException(
              'This account requires email verification.',
            );
          }
        } else {
          // 2. Check whether the email already belongs to another account.
          const existingUser = await this.usersService.findByEmailForUpdate(
            manager,
            googleUser.email,
          );

          if (existingUser) {
            throw new ConflictException(
              'An account with this email already exists. Please sign in using your existing login method.',
            );
          }

          // 3. A new Google account requires terms acceptance.
          if (dto.acceptTerms !== true) {
            throw new BadRequestException(
              'You must accept the terms and conditions to create an account.',
            );
          }

          // 4. Generate a unique username.
          const username = await this.generateGoogleUsername(
            manager,
            googleUser.email,
          );

          // 5. Create the verified user.
          user = await this.usersService.create(manager, {
            email: googleUser.email,
            email_verified_at: now,
            terms_accepted_at: now,
            terms_version: termsVersion,
            privacy_accepted_at: now,
            privacy_version: privacyVersion,
          });

          // 6. Create the profile.
          const createdProfile = await this.profilesService.create(manager, {
            user_id: user.id,
            username,
            display_name: googleUser.displayName,
          });

          profile = {
            username: createdProfile.username,
            displayName: createdProfile.display_name,
            avatarUrl: createdProfile.avatar_url,
            bio: createdProfile.bio,
          };
          // 7. Save the Google identity.
          await this.identitiesService.create(manager, {
            user_id: user.id,
            provider: AuthProvider.GOOGLE,
            provider_user_id: googleUser.googleId,
          });

          await this.auditService.record(manager, {
            user_id: user.id,
            event_type: AuthEventType.REGISTERED,
            ip_address: context.ipAddress,
            user_agent: context.userAgent,
            metadata: {
              registration_method: 'GOOGLE',
            },
          });
        }

        // 8. Create the same server-managed session as normal login.
        await this.sessionsService.create(manager, {
          user_id: user.id,
          token_hash: tokenHash,
          expires_at: expiresAt,
          ip_address: context.ipAddress,
          user_agent: context.userAgent,
        });

        await this.auditService.record(manager, {
          user_id: user.id,
          event_type: AuthEventType.LOGIN_SUCCESS,
          ip_address: context.ipAddress,
          user_agent: context.userAgent,
          metadata: {
            login_method: 'GOOGLE',
          },
        });

        return {
          id: user.id,
          email: user.email,
          emailVerified: true,
          onboardingCompleted,
          profile,
        };
      });

      return {
        user: result,
        sessionToken: rawToken,
        expiresAt,
      };
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (
          error as QueryFailedError & {
            driverError?: { code?: string };
          }
        ).driverError?.code === '23505'
      ) {
        throw new ConflictException(
          'This account could not be created because the email, username, or Google identity is already in use. Please try signing in again.',
        );
      }

      throw error;
    }
  }

  async completeOnboarding(user: AuthenticatedUser, dto: CompleteOnboardingDto) {
    if (dto.additionalLanguages.includes(dto.primaryLanguage)) {
      throw new BadRequestException(
        'The primary language cannot also be an additional language.',
      );
    }

    const profile = await this.dataSource.transaction((manager) =>
      this.profilesService.completeOnboarding(manager, user.id, {
        display_name: dto.displayName,
        bio: dto.bio?.trim() || null,
        experience_level: dto.experienceLevel,
        primary_language: dto.primaryLanguage,
        additional_languages: dto.additionalLanguages,
        coding_goals: dto.goals,
      }),
    );

    return {
      message: 'Onboarding completed.',
      user: {
        id: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
        onboardingCompleted: true,
        profile: {
          ...user.profile,
          displayName: profile.display_name,
          bio: profile.bio,
        },
      },
    };
  }

  async logout(
    user: AuthenticatedUser,
    context: {
      ipAddress: string | null;
      userAgent: string | null;
    },
  ) {
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      const revoked = await this.sessionsService.revokeCurrentSession(
        manager,
        user.sessionId,
        user.id,
        now,
      );

      if (revoked) {
        await this.auditService.record(manager, {
          user_id: user.id,
          event_type: AuthEventType.LOGOUT,
          ip_address: context.ipAddress,
          user_agent: context.userAgent,
        });
      }
    });

    return { message: 'Logout successful.' };
  }

  async logoutAll(
    user: AuthenticatedUser,
    context: {
      ipAddress: string | null;
      userAgent: string | null;
    },
  ) {
    const now = new Date();

    const revokedCount = await this.dataSource.transaction(async (manager) => {
      const count = await this.sessionsService.revokeAllUserSessions(
        manager,
        user.id,
        now,
      );

      await this.auditService.record(manager, {
        user_id: user.id,
        event_type: AuthEventType.LOGOUT_ALL,
        ip_address: context.ipAddress,
        user_agent: context.userAgent,
        metadata: { revoked_sessions: count },
      });

      return count;
    });

    return {
      message: 'Logged out from all devices successfully.',
      revokedSessions: revokedCount,
    };
  }

  async getActiveSessions(userId: string) {
    return this.sessionsService.findActiveUserSessions(
      this.dataSource.manager,
      userId,
      new Date(),
    );
  }

  async revokeSession(
    user: AuthenticatedUser,
    sessionId: string,
    context: {
      ipAddress: string | null;
      userAgent: string | null;
    },
  ) {
    const now = new Date();

    const revoked = await this.dataSource.transaction(async (manager) => {
      const result = await this.sessionsService.revokeSession(
        manager,
        sessionId,
        user.id,
        now,
      );

      if (result) {
        await this.auditService.record(manager, {
          user_id: user.id,
          event_type: AuthEventType.SESSION_REVOKED,
          ip_address: context.ipAddress,
          user_agent: context.userAgent,
          metadata: {
            revoked_session_id: sessionId,
          },
        });
      }

      return result;
    });

    if (!revoked) {
      throw new NotFoundException('Session not found or already revoked.');
    }

    return { message: 'Session revoked successfully.' };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const now = new Date();

    const resetToken = await this.dataSource.transaction(async (manager) => {
      const user = await this.usersService.findByEmailForUpdate(manager, email);

      if (
        !user ||
        user.status !== UserStatus.ACTIVE ||
        !(await this.credentialsService.exists(manager, user.id))
      ) {
        return null;
      }

      await this.tokensService.invalidateActivePasswordResetTokens(
        manager,
        user.id,
        now,
      );

      const { rawToken, tokenHash } = generateSecureToken();

      await this.tokensService.create(manager, {
        user_id: user.id,
        token_hash: tokenHash,
        type: AuthTokenType.PASSWORD_RESET,
        expires_at: new Date(now.getTime() + 30 * 60 * 1000),
      });

      return {
        email: user.email,
        rawToken,
      };
    });

    if (resetToken) {
      try {
        await this.mailService.sendPasswordResetEmail(
          resetToken.email,
          resetToken.rawToken,
        );
      } catch (error) {
        this.logger.error(
          'Failed to send password reset email',
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    return {
      message:
        'If an account exists with that email, you will receive password reset instructions.',
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = hashToken(dto.token);
    const now = new Date();

    const newPasswordHash = await this.passwordService.hash(dto.newPassword);

    await this.dataSource.transaction(async (manager) => {
      const token = await this.tokensService.consumePasswordResetToken(
        manager,
        tokenHash,
        now,
      );

      if (!token) {
        throw new BadRequestException(
          'Password reset link is invalid or expired.',
        );
      }

      await this.credentialsService.updatePassword(
        manager,
        token.user_id,
        newPasswordHash,
        now,
      );

      await this.tokensService.invalidateActivePasswordResetTokens(
        manager,
        token.user_id,
        now,
      );

      await this.sessionsService.revokeAllUserSessions(
        manager,
        token.user_id,
        now,
      );

      await this.auditService.record(manager, {
        user_id: token.user_id,
        event_type: AuthEventType.PASSWORD_RESET_COMPLETED,
      });
    });

    return {
      message: 'Password has been reset successfully. Please log in again.',
    };
  }

  private async generateGoogleUsername(
    manager: EntityManager,
    email: string,
  ): Promise<string> {
    const localPart = email.split('@')[0] ?? 'user';

    const base = localPart
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 22);

    const usernameBase = base.length >= 3 ? base : 'user';

    for (let attempt = 0; attempt < 10; attempt++) {
      const suffix = randomBytes(3).toString('hex');
      const username = `${usernameBase}_${suffix}`;

      const exists = await this.profilesService.usernameExists(
        manager,
        username,
      );

      if (!exists) {
        return username;
      }
    }

    throw new ConflictException(
      'Unable to generate a username. Please try again.',
    );
  }
}
