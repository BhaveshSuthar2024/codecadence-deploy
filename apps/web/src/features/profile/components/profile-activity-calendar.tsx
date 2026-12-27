"use client";
import { useState } from "react";
import { useProfileActivity } from "../hooks/use-profile";
import { activityCalendarRange } from "../utils/profile-utils";
import type { ProfileSummary } from "../types/profile.types";
import { ProfileHeatmap, type HeatmapPeriod } from "./profile-heatmap";
import { ProfilePanel, ProfileRequestError } from "./profile-primitives";

export function ProfileActivityCalendar({
  username,
  summary,
  ownerUserId,
}: {
  username: string;
  summary: ProfileSummary;
  ownerUserId?: string;
}) {
  const [period, setPeriod] = useState<HeatmapPeriod>("current");
  const year = Number(
    new Intl.DateTimeFormat("en", {
      timeZone: summary.activityTimezone,
      year: "numeric",
    }).format(new Date(summary.asOf)),
  );
  const query = useProfileActivity(
    username,
    activityCalendarRange(period, summary.asOf, summary.activityTimezone),
    ownerUserId,
  );
  if (query.isError)
    return (
      <ProfileRequestError
        message="Couldn’t load the activity calendar."
        retry={() => void query.refetch()}
      />
    );
  if (!query.data)
    return (
      <ProfilePanel className="p-6">
        <p role="status" className="text-sm text-ink-2">
          Loading activity calendar…
        </p>
      </ProfilePanel>
    );
  return (
    <ProfileHeatmap
      period={period}
      periods={["current", year, year - 1]}
      days={query.data.days}
      timezone={query.data.activityTimezone}
      currentStreak={summary.statistics.currentStreak}
      longestStreak={summary.statistics.longestStreak}
      totalActiveDays={summary.statistics.totalActiveDays}
      onPeriodChange={setPeriod}
    />
  );
}
