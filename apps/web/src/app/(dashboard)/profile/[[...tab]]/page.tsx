import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ProfilePage } from "@/features/profile/components/profile-page";
import { ProfileLoadingState } from "@/features/profile/components/profile-primitives";
import type { ProfileTab } from "@/features/profile/types/profile.types";
import { OnboardingAccessGuard } from "@/features/auth/components/onboarding-access-guard";

export const metadata: Metadata = {
  title: "Your profile | CodeCadence",
  description: "Your CodeCadence problem-solving journey.",
  robots: { index: false },
};

const TABS = new Set<ProfileTab>([
  "overview",
  "progress",
  "achievements",
  "activity",
]);

export default async function OwnProfileRoute({
  params,
}: {
  params: Promise<{ tab?: string[] }>;
}) {
  const { tab = [] } = await params;
  const activeTab = (tab[0] ?? "overview") as ProfileTab;
  if (tab.length > 1 || !TABS.has(activeTab)) notFound();

  return (
    <Suspense fallback={<ProfileLoadingState />}>
      <OnboardingAccessGuard>
        <ProfilePage username={null} activeTab={activeTab} />
      </OnboardingAccessGuard>
    </Suspense>
  );
}
