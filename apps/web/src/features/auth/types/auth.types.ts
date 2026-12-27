export interface AuthUser {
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
}

export interface AuthUserResponse {
  user: AuthUser;
}

export interface AuthMessageResponse {
  message: string;
}

export interface AuthMutationResponse extends AuthMessageResponse {
  user: AuthUser;
}

export interface RegisterRequest {
  displayName: string;
  username: string;
  email: string;
  password: string;
  acceptTerms: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface GoogleLoginRequest {
  idToken: string;
  acceptTerms?: boolean;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}
