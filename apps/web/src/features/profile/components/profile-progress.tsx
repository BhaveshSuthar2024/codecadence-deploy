"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  ChevronDown,
} from "lucide-react";

import { Select } from "@/components/ui/select";
import { ProfilePanel, ProfileSection } from "./profile-primitives";
import type {
  ProfileStatistics,
  LanguageStatistics,
} from "../types/profile.types";
import type {
  PersonalRecord,
  TopicStatistics,
} from "../data/profile-illustration.types";
import { UNAVAILABLE_ARTWORK } from "../data/profile-fixtures";
import { ComingSoonOverlay } from "./coming-soon-overlay";

type TrendRange = "7" | "30" | "90" | "year" | "all";
type TopicSort = "name" | "solved" | "completion";

export function ProfileProgress({
  statistics,
}: {
  statistics: ProfileStatistics;
}) {
  const artwork = UNAVAILABLE_ARTWORK;
  return (
    <div className="space-y-7">
      <ProfileSection
        title="Progress summary"
        description="Unique solved problems and submission activity."
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <Metric
            label="Unique problems solved"
            value={statistics.uniqueSolved}
          />
          <Metric
            label="Submission attempts"
            value={statistics.eligibleSubmissions}
          />
          <Metric
            label="Acceptance rate"
            value={
              statistics.acceptanceRatePercent === null
                ? "\u2014"
                : `${statistics.acceptanceRatePercent.toFixed(1)}%`
            }
          />
          <Metric label="Active days" value={statistics.totalActiveDays} />
          <ComingSoonOverlay label="Average solved per week">
            <Metric
              label="Avg. solved / week"
              value={artwork.statistics.averageProblemsPerWeek}
            />
          </ComingSoonOverlay>
          <ComingSoonOverlay label="Average attempts per solve">
            <Metric
              label="Avg. attempts / solved"
              value={artwork.statistics.averageAttemptsPerSolvedProblem}
            />
          </ComingSoonOverlay>
        </div>
      </ProfileSection>
      <DifficultyProgress statistics={statistics} />
      <ComingSoonOverlay label="Problem-solving trends">
        <ProgressTrends />
      </ComingSoonOverlay>
      <ComingSoonOverlay label="Topic-wise analytics and sorting">
        <TopicBreakdown topics={artwork.topics} />
      </ComingSoonOverlay>
      <div className="grid gap-7 xl:grid-cols-2">
        <LanguageAnalytics languages={statistics.languages} />
        <PersonalRecords
          records={artwork.records}
          longestStreak={statistics.longestStreak}
        />
      </div>
    </div>
  );
}

function DemoLabel() {
  return (
    <span className="rounded border border-line px-2 py-1 text-[11px] font-medium text-ink-2">
      Illustrative demo data
    </span>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <ProfilePanel className="p-3.5">
      <p className="text-xs leading-5 text-ink-2">{label}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
    </ProfilePanel>
  );
}

function DifficultyProgress({ statistics }: { statistics: ProfileStatistics }) {
  const rows = [
    {
      name: "Beginner",
      solved: statistics.solvedByDifficulty.BEGINNER,
      total: statistics.publishedProblemsByDifficulty.BEGINNER,
      color: "bg-indigo-400",
      text: "text-indigo-400",
      illustration: UNAVAILABLE_ARTWORK.statistics.beginnerSolved,
      illustrationTotal: 240,
    },
    {
      name: "Easy",
      solved: statistics.solvedByDifficulty.EASY,
      total: statistics.publishedProblemsByDifficulty.EASY,
      color: "bg-easy",
      text: "text-easy",
      illustration: UNAVAILABLE_ARTWORK.statistics.easySolved,
      illustrationTotal: 240,
    },
    {
      name: "Medium",
      solved: statistics.solvedByDifficulty.MEDIUM,
      total: statistics.publishedProblemsByDifficulty.MEDIUM,
      color: "bg-medium",
      text: "text-medium",
      illustration: UNAVAILABLE_ARTWORK.statistics.mediumSolved,
      illustrationTotal: 310,
    },
    {
      name: "Hard",
      solved: statistics.solvedByDifficulty.HARD,
      total: statistics.publishedProblemsByDifficulty.HARD,
      color: "bg-hard",
      text: "text-hard",
      illustration: UNAVAILABLE_ARTWORK.statistics.hardSolved,
      illustrationTotal: 130,
    },
  ];

  return (
    <ProfileSection title="Difficulty-wise progress">
      <div className="grid gap-3 lg:grid-cols-4">
        {rows.map((row) => {
          const progress = row.total
            ? Math.round((row.solved / row.total) * 100)
            : 0;
          const accepted = Math.round(
            (row.illustration / UNAVAILABLE_ARTWORK.statistics.problemsSolved) *
              UNAVAILABLE_ARTWORK.statistics.acceptedSubmissions,
          );
          return (
            <ProfilePanel key={row.name} className="p-4">
              <div className="flex items-center justify-between">
                <h3 className={`text-sm font-semibold ${row.text}`}>
                  {row.name}
                </h3>
                <span className="text-xs tabular-nums text-ink-2">
                  {progress}% of catalog
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-2xl font-semibold tabular-nums">
                  {row.solved}
                </span>
                <span className="text-xs text-ink-2">/ {row.total} solved</span>
              </div>
              <div
                className="mt-3 h-1.5 overflow-hidden rounded-full bg-hover"
                role="progressbar"
                aria-label={`${row.name} problems solved`}
                aria-valuemin={0}
                aria-valuemax={Math.max(row.total, 1)}
                aria-valuenow={row.solved}
              >
                <span
                  className={`block h-full rounded-full ${row.color}`}
                  style={{ width: `${progress}%` }}
                />
              </div>
              <ComingSoonOverlay label={row.name + " submission analytics"}>
                {" "}
                <p className="mt-3 text-xs text-ink-2">
                  {accepted} accepted submissions ·{" "}
                  {Math.round(
                    (accepted /
                      (accepted +
                        (row.illustrationTotal - row.illustration) * 0.7)) *
                      100,
                  )}
                  % acceptance
                </p>
              </ComingSoonOverlay>
            </ProfilePanel>
          );
        })}
      </div>
    </ProfileSection>
  );
}

function ProgressTrends() {
  const [range, setRange] = useState<TrendRange>("30");
  const [metric, setMetric] = useState<"problems" | "accepted" | "success">(
    "problems",
  );
  const points = useMemo(() => {
    const length =
      range === "7" ? 7 : range === "90" ? 13 : range === "year" ? 12 : 15;
    return Array.from({ length }, (_, index) => {
      const base = (index * 7 + Number(range === "all" ? 30 : range)) % 13;
      if (metric === "accepted") return 3 + base * 2;
      if (metric === "success") return 30 + ((base * 11) % 65);
      return base + (index % 4 === 0 ? 2 : 0);
    });
  }, [metric, range]);
  const max = Math.max(...points, 1);
  const chartPoints = points
    .map(
      (point, index) =>
        `${(index / Math.max(points.length - 1, 1)) * 100},${94 - (point / max) * 78}`,
    )
    .join(" ");

  return (
    <ProfileSection
      title="Problem-solving trends"
      description="Trend fixtures are illustrative, not account history."
      action={<DemoLabel />}
    >
      <ProfilePanel className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex flex-wrap gap-1"
            role="group"
            aria-label="Trend metric"
          >
            {(
              [
                ["problems", "Problems solved"],
                ["accepted", "Accepted submissions"],
                ["success", "Success rate"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setMetric(value)}
                aria-pressed={metric === value}
                className={`focus-ring rounded-md px-2.5 py-1.5 text-xs ${
                  metric === value
                    ? "bg-active font-medium text-ink"
                    : "text-ink-2 hover:bg-hover"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs text-ink-2">
            Period
            <Select
              value={range}
              onChange={(event) => setRange(event.target.value as TrendRange)}
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="year">This year</option>
              <option value="all">All time</option>
            </Select>
          </label>
        </div>
        <div className="mt-4 h-48 rounded-md bg-canvas px-3 py-4">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`Illustrative ${metric} trend for ${range === "year" ? "this year" : range === "all" ? "all time" : `the last ${range} days`}`}
            className="h-full w-full overflow-visible"
          >
            {[25, 50, 75].map((y) => (
              <line
                key={y}
                x1="0"
                x2="100"
                y1={y}
                y2={y}
                stroke="rgb(var(--line))"
                strokeDasharray="1 2"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <polyline
              points={chartPoints}
              fill="none"
              stroke="rgb(var(--accent))"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-ink-2">
          <span>{range === "year" ? "Jan" : "Earlier"}</span>
          <span>{range === "year" ? "Dec" : "Recent"}</span>
        </div>
      </ProfilePanel>
    </ProfileSection>
  );
}

function TopicBreakdown({ topics }: { topics: TopicStatistics[] }) {
  const [sort, setSort] = useState<TopicSort>("solved");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const sortedTopics = useMemo(() => {
    return [...topics].sort((a, b) => {
      const difference =
        sort === "name"
          ? a.name.localeCompare(b.name)
          : sort === "completion"
            ? (a.total ? a.solved / a.total : -1) -
              (b.total ? b.solved / b.total : -1)
            : a.solved - b.solved;
      return direction === "asc" ? difference : -difference;
    });
  }, [direction, sort, topics]);

  function changeSort(next: TopicSort) {
    if (sort === next) {
      setDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSort(next);
      setDirection(next === "name" ? "asc" : "desc");
    }
  }

  return (
    <ProfileSection
      title="Topic-wise progress"
      description="Unique solved problems grouped by topic."
      action={<DemoLabel />}
    >
      <ProfilePanel className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-[13px]">
            <thead className="border-b border-line bg-canvas text-[11px] uppercase tracking-wide text-ink-2">
              <tr>
                <th scope="col" className="px-4 py-3">
                  <SortButton
                    label="Topic"
                    active={sort === "name"}
                    onClick={() => changeSort("name")}
                    direction={direction}
                  />
                </th>
                <th scope="col" className="px-3 py-3 text-right">
                  <SortButton
                    label="Solved"
                    active={sort === "solved"}
                    onClick={() => changeSort("solved")}
                    direction={direction}
                  />
                </th>
                <th scope="col" className="px-3 py-3 text-right">
                  Easy
                </th>
                <th scope="col" className="px-3 py-3 text-right">
                  Medium
                </th>
                <th scope="col" className="px-3 py-3 text-right">
                  Hard
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  <SortButton
                    label="Completion"
                    active={sort === "completion"}
                    onClick={() => changeSort("completion")}
                    direction={direction}
                  />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sortedTopics.map((topic) => {
                const completion =
                  topic.total === null
                    ? null
                    : Math.round((topic.solved / topic.total) * 100);
                return (
                  <tr key={topic.slug}>
                    <th scope="row" className="px-4 py-3 font-medium">
                      {topic.name}
                    </th>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {topic.solved}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {topic.easySolved}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {topic.mediumSolved}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {topic.hardSolved}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-ink-2">
                      {completion === null ? "—" : `${completion}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ProfilePanel>
    </ProfileSection>
  );
}

function SortButton({
  label,
  active,
  direction,
  onClick,
}: {
  label: string;
  active: boolean;
  direction: "asc" | "desc";
  onClick: () => void;
}) {
  const Icon = direction === "asc" ? ArrowUpWideNarrow : ArrowDownWideNarrow;
  return (
    <button
      type="button"
      onClick={onClick}
      className="focus-ring inline-flex items-center gap-1 rounded hover:text-ink"
      aria-label={`Sort by ${label}${active ? `, currently ${direction}ending` : ""}`}
    >
      {label}
      {active ? (
        <Icon className="h-3 w-3" aria-hidden="true" />
      ) : (
        <ChevronDown className="h-3 w-3 opacity-0" aria-hidden="true" />
      )}
    </button>
  );
}

function LanguageAnalytics({ languages }: { languages: LanguageStatistics[] }) {
  const illustrations = UNAVAILABLE_ARTWORK.languages;
  return (
    <ProfileSection
      title="Programming languages"
      description="Unique published problems solved per language; one problem may count in multiple languages."
    >
      {languages.length === 0 ? (
        <ProfilePanel className="p-5 text-sm text-ink-2">
          No accepted language activity yet.
        </ProfilePanel>
      ) : (
        <ProfilePanel className="divide-y divide-line px-4 sm:px-5">
          {languages.map((language) => {
            const illustration =
              illustrations.find((item) => item.name === language.name) ??
              illustrations[0];
            const total = illustrations.reduce(
              (sum, item) => sum + item.submissions,
              0,
            );
            const share = total ? (100 * illustration.submissions) / total : 0;
            const rate = illustration.submissions
              ? Math.round(
                  (100 * illustration.accepted) / illustration.submissions,
                )
              : 0;
            return (
              <div key={language.name} className="py-3 first:pt-4 last:pb-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-medium">
                    {language.name}
                    <span className="ml-2 text-xs font-normal text-ink-2">
                      {language.uniqueSolved} unique solved
                    </span>
                  </span>
                  <ComingSoonOverlay
                    label={language.name + " acceptance analytics"}
                    inline
                    className="min-w-40"
                  >
                    <span className="text-xs text-ink-2">
                      {illustration.accepted} accepted · {rate}% acceptance
                    </span>
                  </ComingSoonOverlay>
                </div>
                <ComingSoonOverlay label={language.name + " submission share"}>
                  <div className="mt-2 flex items-center gap-3">
                    <div
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-hover"
                      role="progressbar"
                      aria-label={`${language.name} share of submissions`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(share)}
                    >
                      <span
                        className="block h-full rounded-full bg-accent"
                        style={{ width: `${share}%` }}
                      />
                    </div>
                    <span className="w-16 text-right text-xs tabular-nums text-ink-2">
                      {illustration.submissions} total
                    </span>
                  </div>
                </ComingSoonOverlay>
              </div>
            );
          })}
        </ProfilePanel>
      )}
    </ProfileSection>
  );
}

function PersonalRecords({
  records,
  longestStreak,
}: {
  records: PersonalRecord[];
  longestStreak: number;
}) {
  return (
    <ProfileSection
      title="Personal records"
      description="Your longest streak, with additional records coming soon."
      action={
        <ComingSoonOverlay
          label="Additional personal records"
          inline
          className="min-w-40"
        >
          <DemoLabel />
        </ComingSoonOverlay>
      }
    >
      <ProfilePanel className="grid gap-x-6 divide-y divide-line px-4 sm:grid-cols-2 sm:divide-y-0 sm:px-5">
        {records.map((record, index) => (
          <div
            key={record.label}
            className={`py-3 first:pt-4 last:pb-4 sm:border-b sm:border-line ${
              index >= records.length - 2 ? "sm:border-b-0" : ""
            }`}
          >
            {record.label === "Longest streak" ? (
              <>
                <p className="text-xs text-ink-2">{record.label}</p>
                <p className="mt-1 text-base font-semibold tabular-nums">
                  {longestStreak} {longestStreak === 1 ? "day" : "days"}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-3">
                  {record.description}
                </p>
              </>
            ) : (
              <ComingSoonOverlay label={record.label + " record"}>
                <p className="text-xs text-ink-2">{record.label}</p>
                <p className="mt-1 text-base font-semibold tabular-nums">
                  {record.value}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-3">
                  {record.description}
                </p>
              </ComingSoonOverlay>
            )}
          </div>
        ))}
      </ProfilePanel>
    </ProfileSection>
  );
}
