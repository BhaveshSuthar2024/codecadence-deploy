import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Request } from 'express';

import { hashToken } from '../../common/security/token.util.js';
import { SessionsService } from '../../sessions/sessions.service.js';
import { getSessionCookieName } from '../session-cookie.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../interfaces/authenticated-request.interface.js';

@Injectable()
export class OptionalSessionAuthGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessionsService: SessionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & Partial<AuthenticatedRequest>>();
    const sessionToken = request.cookies?.[getSessionCookieName()];

    if (sessionToken === undefined) {
      return true;
    }

    if (typeof sessionToken !== 'string') {
      throw new UnauthorizedException('Session is invalid or expired.');
    }

    const session = await this.sessionsService.findActiveByTokenHash(
      this.dataSource.manager,
      hashToken(sessionToken),
      new Date(),
    );

    if (!session?.user) {
      throw new UnauthorizedException('Session is invalid or expired.');
    }

    const user: AuthenticatedUser = {
      id: session.user.id,
      email: session.user.email,
      emailVerified: true,
      onboardingCompleted: Boolean(
        session.user.profile?.onboarding_completed_at,
      ),
      profile: {
        username: session.user.profile?.username ?? null,
        displayName: session.user.profile?.display_name ?? null,
        avatarUrl: session.user.profile?.avatar_url ?? null,
        bio: session.user.profile?.bio ?? null,
      },
      sessionId: session.id,
    };

    request.user = user;
    return true;
  }
}
