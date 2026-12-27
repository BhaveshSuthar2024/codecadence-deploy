import type { Metadata } from "next";

import { OnboardingAccessGuard } from "@/features/auth/components/onboarding-access-guard";
import { OnboardingFlow } from "@/features/onboarding/components/onboarding-flow";

export const metadata: Metadata = {
  title: "Set up your cadence | CodeCadence",
};

export default function OnboardingPage() {
  return (
    <OnboardingAccessGuard mode="onboarding">
      <OnboardingFlow />
    </OnboardingAccessGuard>
  );
}
