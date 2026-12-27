import { apiRequest } from "@/lib/api/client";

import type {
  AuthMessageResponse,
  AuthMutationResponse,
  AuthUserResponse,
  GoogleLoginRequest,
  LoginRequest,
  RegisterRequest,
  ResetPasswordRequest,
} from "../types/auth.types";

export function getCurrentUser(signal?: AbortSignal) {
  return apiRequest<AuthUserResponse>("/auth/me", { signal });
}

export function login(credentials: LoginRequest) {
  return apiRequest<AuthMutationResponse>("/auth/login", {
    method: "POST",
    body: credentials,
  });
}

export function register(payload: RegisterRequest) {
  return apiRequest<AuthMutationResponse>("/auth/register", {
    method: "POST",
    body: payload,
  });
}

export function verifyEmail(token: string) {
  return apiRequest<AuthMessageResponse>("/auth/verify-email", {
    method: "POST",
    body: { token },
  });
}

export function resendVerificationEmail(email: string) {
  return apiRequest<AuthMessageResponse>("/auth/resend-verification", {
    method: "POST",
    body: { email },
  });
}

export function requestPasswordReset(email: string) {
  return apiRequest<AuthMessageResponse>("/auth/forgot-password", {
    method: "POST",
    body: { email },
  });
}

export function resetPassword(payload: ResetPasswordRequest) {
  return apiRequest<AuthMessageResponse>("/auth/reset-password", {
    method: "POST",
    body: payload,
  });
}

export function googleLogin(payload: GoogleLoginRequest) {
  return apiRequest<AuthMutationResponse>("/auth/google", {
    method: "POST",
    body: payload,
  });
}

export function logout() {
  return apiRequest<AuthMessageResponse>("/auth/logout", {
    method: "POST",
  });
}
