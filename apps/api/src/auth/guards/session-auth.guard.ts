import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';
import { SessionsService } from '../../sessions/sessions.service.js';
import { hashToken } from '../../common/security/token.util.js';
import { getSessionCookieName } from '../session-cookie.js';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessionsService: SessionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    const sessionToken = request.cookies?.[getSessionCookieName()];

    if (!sessionToken || typeof sessionToken !== 'string') {
      throw new UnauthorizedException('Authentication required.');
    }

    const tokenHash = hashToken(sessionToken);

    const session = await this.sessionsService.findActiveByTokenHash(
      this.dataSource.manager,
      tokenHash,
      new Date(),
    );

    if (!session || !session.user) {
      throw new UnauthorizedException('Session is invalid or expired.');
    }

    request.user = {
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

    return true;
  }
}
