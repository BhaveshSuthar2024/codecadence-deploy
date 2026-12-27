import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

@Injectable()
export class OnboardingCompleteGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<
      Partial<AuthenticatedRequest>
    >();

    if (!request.user) {
      throw new UnauthorizedException('Authentication required.');
    }

    if (!request.user.onboardingCompleted) {
      throw new ForbiddenException('Complete onboarding to continue.');
    }

    return true;
  }
}
