import { apiRequest } from "@/lib/api/client";
import type { AuthMutationResponse } from "@/features/auth/types/auth.types";
import type { OnboardingSubmission } from "../types/onboarding";

export function completeOnboarding(payload: OnboardingSubmission) {
  return apiRequest<AuthMutationResponse>("/auth/onboarding", {
    method: "PATCH",
    body: payload,
  });
}
