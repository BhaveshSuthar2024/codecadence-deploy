"use client";
import { ComingSoonOverlay } from "./coming-soon-overlay";

import { useMemo, useState } from "react";
import { Check, LockKeyhole, Pin } from "lucide-react";

import { controlStyles } from "@/components/ui/control";
import { AchievementIcon } from "./profile-overview";
import {
  EmptyProfileState,
  ProfilePanel,
  ProfileSection,
} from "./profile-primitives";
import { formatProfileDate } from "../utils/profile-utils";
import type {
  Achievement,
  AchievementCategory,
} from "../data/profile-illustration.types";

const CATEGORIES: ("All" | AchievementCategory)[] = [
  "All",
  "Problem milestones",
  "Consistency",
  "Difficulty",
  "Topics",
  "Languages",
];

export function ProfileAchievements({
  achievements,
  isOwner,
  onToggleFeatured,
}: {
  achievements: Achievement[];
  isOwner: boolean;
  onToggleFeatured: (id: string) => void;
}) {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const earned = useMemo(
    () =>
      achievements.filter(
        (achievement) =>
          achievement.earnedAt &&
          (category === "All" || achievement.category === category),
      ),
    [achievements, category],
  );
  const locked = useMemo(
    () =>
      achievements.filter(
        (achievement) =>
          !achievement.earnedAt &&
          (category === "All" || achievement.category === category),
      ),
    [achievements, category],
  );
  const featuredCount = achievements.filter(
    (achievement) => achievement.featured && achievement.earnedAt,
  ).length;
  const milestoneHistory = achievements
    .filter((achievement) => achievement.earnedAt)
    .sort((a, b) => b.earnedAt!.localeCompare(a.earnedAt!));

  return (
    <div className="space-y-7">
      <ComingSoonOverlay label="Achievement category filters">
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Filter achievements by category"
        >
          {CATEGORIES.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              aria-pressed={category === item}
              className={controlStyles({
                variant: category === item ? "solid" : "outline",
                className: "h-8 text-xs",
              })}
            >
              {item}
            </button>
          ))}
        </div>
      </ComingSoonOverlay>
      <ComingSoonOverlay label="Achievement showcase">
        <ProfileSection
          title="Achievement showcase"
          description={
            isOwner
              ? "Choose up to three earned achievements to feature on your overview."
              : "Selected milestones from this demo profile."
          }
          action={
            <span className="rounded border border-line px-2 py-1 text-[11px] text-ink-2">
              Illustrative demo data
            </span>
          }
        >
          {isOwner && (
            <p className="mb-3 text-xs text-ink-2" role="status">
              {featuredCount} of 3 featured
            </p>
          )}
          {earned.length === 0 ? (
            <EmptyProfileState
              title="No achievements in this category"
              description="Keep practicing; your milestones will appear here."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {earned.map((achievement) => (
                <ProfilePanel key={achievement.id} className="relative p-4">
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => onToggleFeatured(achievement.id)}
                      aria-pressed={achievement.featured}
                      disabled={!achievement.featured && featuredCount >= 3}
                      className={controlStyles({
                        variant: achievement.featured ? "solid" : "ghost",
                        className:
                          "absolute right-3 top-3 h-8 gap-1 px-2 text-xs",
                      })}
                      title={
                        achievement.featured
                          ? "Remove from overview"
                          : featuredCount >= 3
                            ? "Remove a featured achievement before adding another"
                            : "Feature on overview"
                      }
                    >
                      {achievement.featured ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {achievement.featured ? "Featured" : "Feature"}
                    </button>
                  )}
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-hover text-accent">
                    <AchievementIcon
                      icon={achievement.icon}
                      className="h-5 w-5"
                    />
                  </div>
                  <p className="mt-4 text-[10px] font-semibold uppercase tracking-wide text-ink-2">
                    {achievement.category}
                  </p>
                  <h3 className="mt-1 text-base font-semibold">
                    {achievement.title}
                  </h3>
                  <p className="mt-1 min-h-10 text-[13px] leading-5 text-ink-2">
                    {achievement.description}
                  </p>
                  {achievement.earnedAt && (
                    <p className="mt-3 text-xs text-ink-3">
                      Earned {formatProfileDate(achievement.earnedAt)}
                    </p>
                  )}
                </ProfilePanel>
              ))}
            </div>
          )}
        </ProfileSection>
      </ComingSoonOverlay>

      <ComingSoonOverlay label="Locked achievements">
        <ProfileSection
          title="Locked achievements"
          description="Progress indicators illustrate the unlock requirements."
        >
          {locked.length === 0 ? (
            <EmptyProfileState
              title="All listed achievements unlocked"
              description="More milestones can be added as the platform grows."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {locked.map((achievement) => {
                const progress = Math.min(
                  100,
                  Math.round((achievement.progress / achievement.goal) * 100),
                );
                return (
                  <ProfilePanel key={achievement.id} className="p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-2">
                        <LockKeyhole className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-2">
                          {achievement.category}
                        </p>
                        <h3 className="mt-1 text-sm font-semibold">
                          {achievement.title}
                        </h3>
                      </div>
                    </div>
                    <p className="mt-3 text-xs leading-5 text-ink-2">
                      {achievement.description}
                    </p>
                    <div className="mt-3 flex items-center justify-between gap-3 text-xs">
                      <span className="text-ink-2">
                        Requirement: {achievement.goal.toLocaleString()}
                      </span>
                      <span className="font-medium tabular-nums">
                        {achievement.progress.toLocaleString()} /{" "}
                        {achievement.goal.toLocaleString()}
                      </span>
                    </div>
                    <div
                      className="mt-2 h-1.5 overflow-hidden rounded-full bg-hover"
                      role="progressbar"
                      aria-label={`${achievement.title} progress`}
                      aria-valuemin={0}
                      aria-valuemax={achievement.goal}
                      aria-valuenow={achievement.progress}
                    >
                      <span
                        className="block h-full rounded-full bg-accent"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </ProfilePanel>
                );
              })}
            </div>
          )}
        </ProfileSection>
      </ComingSoonOverlay>

      <ComingSoonOverlay label="Milestone timeline">
        <ProfileSection
          title="Milestone timeline"
          description="Dates shown here are part of the demo fixture."
        >
          <ProfilePanel className="divide-y divide-line">
            {milestoneHistory.map((achievement) => (
              <div
                key={achievement.id}
                className="flex items-center gap-3 px-4 py-3 first:pt-4 last:pb-4"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-hover text-accent">
                  <AchievementIcon
                    icon={achievement.icon}
                    className="h-4 w-4"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">{achievement.title}</p>
                  <p className="text-xs text-ink-2">
                    {achievement.description}
                  </p>
                </div>
                <time
                  dateTime={achievement.earnedAt ?? undefined}
                  className="shrink-0 text-xs text-ink-2"
                >
                  {achievement.earnedAt
                    ? formatProfileDate(achievement.earnedAt)
                    : ""}
                </time>
              </div>
            ))}
          </ProfilePanel>
        </ProfileSection>
      </ComingSoonOverlay>
    </div>
  );
}
