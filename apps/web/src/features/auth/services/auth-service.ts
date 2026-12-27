import { ApiError } from "@/lib/api/api-error";
import { NotIntegratedError } from "@/lib/not-integrated-error";
import {
  requestPasswordReset as requestPasswordResetApi,
  resendVerificationEmail as resendVerificationEmailApi,
  resetPassword as resetPasswordApi,
} from "../api/auth.api";
import type { AuthFlowErrorKind, ResetPasswordPayload } from "../types/auth";

/**
 * Set NEXT_PUBLIC_USERNAME_CHECK_ENABLED=true once the availability endpoint exists.
 * Until then the UI never claims a username is available or taken.
 */
export const USERNAME_AVAILABILITY_ENABLED = process.env.NEXT_PUBLIC_USERNAME_CHECK_ENABLED === "true";

export const RESEND_COOLDOWN_SECONDS = 60;

/** Throw this from a service when the API reports an expired/invalid token or a generic failure. */
export class AuthFlowError extends Error {
  constructor(
    public readonly kind: AuthFlowErrorKind,
    message = "Authentication request failed",
  ) {
    super(message);
    this.name = "AuthFlowError";
  }
}

export async function checkUsernameAvailability(username: string): Promise<{ available: boolean }> {
  void username;
  throw new NotIntegratedError("Username availability API integration is pending.");
}

export async function resendVerificationEmail(email: string): Promise<void> {
  await resendVerificationEmailApi(email);
}

/** The real endpoint must answer the same way whether or not the account exists. */
export async function requestPasswordReset(email: string): Promise<void> {
  await requestPasswordResetApi(email);
}

export async function resetPassword(payload: ResetPasswordPayload): Promise<void> {
  try {
    await resetPasswordApi({
      token: payload.token,
      newPassword: payload.password,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) {
      throw new AuthFlowError(
        "invalid",
        "This password reset link is invalid, expired, or has already been used.",
      );
    }

    throw error;
  }
}
