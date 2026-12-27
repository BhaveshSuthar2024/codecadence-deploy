import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ProfilePage } from "@/features/profile/components/profile-page";
import { ProfileLoadingState } from "@/features/profile/components/profile-primitives";
import type { ProfileTab } from "@/features/profile/types/profile.types";

const TABS = new Set<ProfileTab>([
  "overview",
  "progress",
  "achievements",
  "activity",
]);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string; tab?: string[] }>;
}): Promise<Metadata> {
  const { username } = await params;
  const normalized = username.replace(/^@/, "");
  return {
    robots: { index: false, follow: false },
    title: `@${normalized} | CodeCadence`,
    description: `View @${normalized}'s CodeCadence developer profile and problem-solving journey.`,
    openGraph: {
      title: `@${normalized} | CodeCadence`,
      description: `A developer profile on CodeCadence.`,
      type: "profile",
      username: normalized,
    },
  };
}

export default async function PublicProfileRoute({
  params,
}: {
  params: Promise<{ username: string; tab?: string[] }>;
}) {
  const { username, tab = [] } = await params;
  const activeTab = (tab[0] ?? "overview") as ProfileTab;
  if (tab.length > 1 || !TABS.has(activeTab)) notFound();

  return (
    <Suspense fallback={<ProfileLoadingState />}>
      <ProfilePage
        username={username.replace(/^@/, "")}
        activeTab={activeTab}
      />
    </Suspense>
  );
}
