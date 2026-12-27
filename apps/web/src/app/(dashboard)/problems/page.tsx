import type { Metadata } from "next";
import { Suspense } from "react";

import { ProblemsPage } from "@/features/problems/components/problems-page";
import { ProblemsSkeleton } from "@/features/problems/components/problems-skeleton";
import { OnboardingAccessGuard } from "@/features/auth/components/onboarding-access-guard";

export const metadata: Metadata = {
  title: "Problems | CodeCadence",
};

export default function ProblemsRoute() {
  // useSearchParams (filters live in the URL) requires a Suspense boundary.
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
          <div className="rounded-lg border border-line bg-surface">
            <ProblemsSkeleton />
          </div>
        </div>
      }
    >
      <OnboardingAccessGuard>
        <ProblemsPage />
      </OnboardingAccessGuard>
    </Suspense>
  );
}
