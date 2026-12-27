"use client";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { ApiError } from "@/lib/api/api-error";
import { useOwnerProfile, useProfileSummary } from "../hooks/use-profile";
import type { ProfileTab, UserProfile } from "../types/profile.types";
import { ProfileHeader } from "./profile-header";
import { ProfileTabs } from "./profile-tabs";
import { ProfileOverview } from "./profile-overview";
import { ProfileProgress } from "./profile-progress";
import { ProfileActivity } from "./profile-activity";
import { ProfileAchievements } from "./profile-achievements";
import { UNAVAILABLE_ARTWORK } from "../data/profile-fixtures";
import { ProfileLoadingState, ProfileRequestError } from "./profile-primitives";

export function ProfilePage({
  username,
  activeTab,
}: {
  username: string | null;
  activeTab: ProfileTab;
}) {
  return username === null ? (
    <OwnerProfilePage activeTab={activeTab} />
  ) : (
    <ProfileContent
      key={username.toLowerCase()}
      username={username}
      activeTab={activeTab}
    />
  );
}
function OwnerProfilePage({ activeTab }: { activeTab: ProfileTab }) {
  const auth = useAuth();
  const owner = useOwnerProfile(
    auth.user?.onboardingCompleted ? auth.user.id : undefined,
  );
  if (auth.status === "error")
    return (
      <ProfileRequestError
        message="We couldn’t verify your account."
        retry={() => void auth.refetchUser()}
      />
    );
  if (owner.isError)
    return (
      <ProfileRequestError
        message={
          owner.error instanceof ApiError && owner.error.status === 401
            ? "Your session has expired. Please sign in again."
            : "Your profile is unavailable."
        }
        retry={() => void owner.refetch()}
      />
    );
  if (!auth.user?.onboardingCompleted || !owner.data)
    return <ProfileLoadingState />;
  if (
    owner.data.username.toLowerCase() !==
    auth.user.profile.username?.toLowerCase()
  )
    return (
      <ProfileRequestError
        message="Your account changed. Reload your profile to continue."
        retry={() => void owner.refetch()}
      />
    );
  return (
    <ProfileContent
      key={auth.user.id}
      username={owner.data.username}
      activeTab={activeTab}
      ownerProfile={owner.data}
      userId={auth.user.id}
    />
  );
}
function ProfileContent({
  username,
  activeTab,
  ownerProfile,
  userId,
}: {
  username: string;
  activeTab: ProfileTab;
  ownerProfile?: UserProfile;
  userId?: string;
}) {
  const query = useProfileSummary(username, userId);
  if (query.isError)
    return (
      <ProfileRequestError
        message={
          query.error instanceof ApiError && query.error.status === 404
            ? "Profile not found or unavailable."
            : "Couldn’t load this profile. Please try again."
        }
        retry={() => void query.refetch()}
      />
    );
  if (!query.data) return <ProfileLoadingState />;
  const summary = query.data,
    profile = ownerProfile ?? summary.profile;
  const basePath = ownerProfile
    ? "/profile"
    : `/u/${encodeURIComponent(profile.username)}`;
  return (
    <div className="w-full space-y-5 px-3 py-5 sm:px-5 sm:py-6 lg:px-4">
      <ProfileHeader
        profile={profile}
        isOwner={!!ownerProfile}
        userId={userId}
      />
      <ProfileTabs basePath={basePath} activeTab={activeTab} />
      {activeTab === "overview" && (
        <ProfileOverview
          summary={summary}
          basePath={basePath}
          ownerUserId={userId}
        />
      )}
      {activeTab === "progress" && (
        <ProfileProgress statistics={summary.statistics} />
      )}
      {activeTab === "achievements" && (
        <ProfileAchievements
          achievements={UNAVAILABLE_ARTWORK.achievements}
          isOwner={!!ownerProfile}
          onToggleFeatured={() => {}}
        />
      )}
      {activeTab === "activity" && (
        <ProfileActivity
          username={profile.username}
          timezone={summary.activityTimezone}
          statistics={summary.statistics}
          ownerUserId={userId}
        />
      )}
      <p className="text-center text-[11px] text-ink-3">
        Published problems · Activity timezone: {summary.activityTimezone}
      </p>
    </div>
  );
}
