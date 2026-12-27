import type { Request } from 'express';

export interface AuthenticatedUser {
  id: string;
  email: string;
  emailVerified: boolean;
  onboardingCompleted: boolean;
  profile: {
    username: string | null;
    displayName: string | null;
    avatarUrl: string | null;
    bio: string | null;
  };
  sessionId: string;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}
