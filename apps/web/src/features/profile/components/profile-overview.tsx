"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Award,
  CalendarDays,
  Check,
  ChevronDown,
  Code2,
  Flame,
  GitCommitHorizontal,
  Globe2,
  Medal,
  Percent,
  Repeat2,
  Send,
  Target,
  Trophy,
} from "lucide-react";
import { cn } from "@/lib/utils";

import { ProfileActivityCalendar } from "./profile-activity-calendar";
import { ComingSoonOverlay } from "./coming-soon-overlay";
import {
  EmptyProfileState,
  InlineLink,
  ProfilePanel,
} from "./profile-primitives";
import {
  UNAVAILABLE_ARTWORK,
  getIllustrativeContributionYear as getContributionYear,
} from "../data/profile-fixtures";
import { formatProfileDate } from "../utils/profile-utils";
import type { ProfileSummary, ProfileStatistics } from "../types/profile.types";
import type {
  Achievement,
  IllustrativeContributionDay as ContributionDay,
  IllustrativeActivity as ProfileActivity,
  TopicStatistics,
} from "../data/profile-illustration.types";

/**
 * Fields this dashboard reads that may not exist on ProfileStatistics yet.
 * Add them to the real type when your API returns them; both default to 0.
 */

/* -------------------------------------------------------------------------- */
/*  Shared bits                                                               */
/* -------------------------------------------------------------------------- */

// Colour tokens. The fallback after the comma is used when the CSS variable
// is not defined, so --beginner and --mle work out of the box.
const BEGINNER_VAR = "--beginner, 129 140 248";
const MLE_VAR = "--mle, 236 72 153";
const color = (cssVar: string, alpha = 1) => `rgb(var(${cssVar}) / ${alpha})`;

function Card({
  title,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <ProfilePanel className={cn("flex h-full flex-col", className)}>
      <div className="flex min-h-[46px] items-center justify-between gap-2 border-b border-line px-4 py-2">
        <h2 className="text-[13px] font-semibold tracking-tight text-ink">
          {title}
        </h2>
        {action}
      </div>
      <div className={cn("flex-1 p-4", bodyClassName)}>{children}</div>
    </ProfilePanel>
  );
}

/* -------------------------------------------------------------------------- */
/*  Layout                                                                    */
/* -------------------------------------------------------------------------- */

/** Builds the trailing 366 days ending today, padding gaps with empty days. */

export function ProfileOverview({
  basePath,
  summary,
  ownerUserId,
}: {
  basePath: string;
  summary: ProfileSummary;
  ownerUserId?: string;
}) {
  const artwork = UNAVAILABLE_ARTWORK;
  return (
    <div className="space-y-4 px-3 sm:px-5">
      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <PracticeSummary statistics={summary.statistics} />
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
          <KpiGrid statistics={summary.statistics} />
          <SubmissionBreakdown statistics={summary.statistics} />
        </div>
      </div>
      <ProfileActivityCalendar
        username={summary.profile.username}
        summary={summary}
        ownerUserId={ownerUserId}
      />
      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ComingSoonOverlay
            label="Performance activity chart"
            className="h-full"
          >
            <ActivityChart demoYear={2026} />
          </ComingSoonOverlay>
        </div>
        <div className="lg:col-span-5">
          <ComingSoonOverlay label="Topic analytics" className="h-full">
            <TopicProgressPreview
              basePath={basePath}
              topics={artwork.topics.slice(0, 6)}
            />
          </ComingSoonOverlay>
        </div>
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <ComingSoonOverlay label="Pinned achievements" className="h-full">
            <FeaturedAchievements
              basePath={basePath}
              achievements={artwork.achievements
                .filter((a) => a.earnedAt && a.featured)
                .slice(0, 4)}
            />
          </ComingSoonOverlay>
        </div>
        <div className="lg:col-span-7">
          <ComingSoonOverlay label="Milestone activity" className="h-full">
            <RecentActivity
              basePath={basePath}
              activities={artwork.activities.slice(0, 5)}
            />
          </ComingSoonOverlay>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Solved gauge (4 difficulties)                                             */
/* -------------------------------------------------------------------------- */

export type Difficulty = "beginner" | "easy" | "medium" | "hard";
/** What the user is pointing at: the ring, one difficulty, or nothing. */
type Focus = "ring" | Difficulty | null;

const DIFFICULTIES: { key: Difficulty; label: string; cssVar: string }[] = [
  { key: "beginner", label: "Beginner", cssVar: BEGINNER_VAR },
  { key: "easy", label: "Easy", cssVar: "--easy" },
  { key: "medium", label: "Medium", cssVar: "--medium" },
  { key: "hard", label: "Hard", cssVar: "--hard" },
];

// Gauge geometry (SVG units; the viewBox is 120 x 120)
const RADIUS = 52;
const STROKE = 5;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SWEEP_DEG = 270; // open at the bottom
const START_DEG = 135; // lower-left, clockwise from 3 o'clock
const GAP_DEG = 8;
const MIN_SHARE = 0.08; // keeps a small difficulty visible on the ring

interface ArcSpec {
  startDeg: number;
  lengthDeg: number;
  ratio: number;
}

const degToLength = (deg: number) => (deg / 360) * CIRCUMFERENCE;

function arc({ startDeg, lengthDeg, ratio }: ArcSpec) {
  const length = degToLength(lengthDeg);
  const offset = -(degToLength(startDeg) + STROKE / 2);
  return {
    offset,
    track: Math.max(length - STROKE, 0.001),
    progress: Math.max(length * ratio - STROKE, 0.001),
  };
}

function computeLayout(
  entries: { key: Difficulty; weight: number; ratio: number }[],
): Record<Difficulty, ArcSpec> {
  const result = Object.fromEntries(
    entries.map((e) => [e.key, { startDeg: 0, lengthDeg: 0, ratio: 0 }]),
  ) as Record<Difficulty, ArcSpec>;

  let visible = entries.filter((entry) => entry.weight > 0);
  if (visible.length === 0)
    visible = entries.map((entry) => ({ ...entry, weight: 1, ratio: 0 }));

  const rawSum = visible.reduce((sum, entry) => sum + entry.weight, 0);
  const weighted = visible.map((entry) => ({
    ...entry,
    weight: Math.max(entry.weight, rawSum * MIN_SHARE),
  }));
  const weightSum = weighted.reduce((sum, entry) => sum + entry.weight, 0);
  const usableDeg = SWEEP_DEG - GAP_DEG * (weighted.length - 1);

  let cursor = 0;
  for (const entry of weighted) {
    const lengthDeg = (usableDeg * entry.weight) / weightSum;
    result[entry.key] = { startDeg: cursor, lengthDeg, ratio: entry.ratio };
    cursor += lengthDeg + GAP_DEG;
  }
  return result;
}

const publishedProblemCount = (statistics: ProfileStatistics) =>
  Object.values(statistics.publishedProblemsByDifficulty).reduce(
    (a, b) => a + b,
    0,
  );
export function PracticeSummary({
  statistics,
}: {
  statistics: ProfileStatistics;
}) {
  const difficultyTotals: Record<Difficulty, number> = {
    beginner: statistics.publishedProblemsByDifficulty.BEGINNER,
    easy: statistics.publishedProblemsByDifficulty.EASY,
    medium: statistics.publishedProblemsByDifficulty.MEDIUM,
    hard: statistics.publishedProblemsByDifficulty.HARD,
  };
  const [focus, setFocus] = useState<Focus>(null);

  const solved: Record<Difficulty, number> = {
    beginner: Math.max(statistics.solvedByDifficulty.BEGINNER, 0),
    easy: Math.max(statistics.solvedByDifficulty.EASY, 0),
    medium: Math.max(statistics.solvedByDifficulty.MEDIUM, 0),
    hard: Math.max(statistics.solvedByDifficulty.HARD, 0),
  };
  const totalSolved = statistics.uniqueSolved;
  const totalProblems = difficultyTotals
    ? DIFFICULTIES.reduce(
        (sum, d) => sum + Math.max(difficultyTotals[d.key], 0),
        0,
      )
    : publishedProblemCount(statistics);

  const ratios = Object.fromEntries(
    DIFFICULTIES.map(({ key }) => {
      const total = difficultyTotals ? Math.max(difficultyTotals[key], 0) : 0;
      const ratio = difficultyTotals
        ? total
          ? Math.min(solved[key] / total, 1)
          : 0
        : solved[key] > 0
          ? 1
          : 0;
      return [key, ratio];
    }),
  ) as Record<Difficulty, number>;

  const layout = computeLayout(
    DIFFICULTIES.map(({ key }) => ({
      key,
      weight: difficultyTotals
        ? Math.max(difficultyTotals[key], 0)
        : solved[key],
      ratio: ratios[key],
    })),
  );

  const acceptance = statistics.acceptanceRatePercent;

  const focusKey = focus && focus !== "ring" ? focus : null;
  const focusedDef = DIFFICULTIES.find((d) => d.key === focusKey);

  /** What the centre of the ring shows for the current focus. */
  let centre: {
    caption?: string;
    whole: string;
    fraction?: string;
    suffix?: string;
    footer?: ReactNode;
  };
  if (focus === "ring") {
    const [whole, fraction] =
      acceptance === null
        ? ["\u2014", undefined]
        : acceptance.toFixed(2).split(".");
    centre = {
      whole,
      fraction: fraction === undefined ? undefined : `.${fraction}%`,
      footer: "Acceptance",
    };
  } else if (focusedDef) {
    const total = difficultyTotals?.[focusedDef.key];
    const completed = total
      ? (solved[focusedDef.key] / total) * 100
      : undefined;
    const value = completed;
    if (value !== undefined) {
      const [whole, fraction] = value.toFixed(2).split(".");
      centre = {
        caption: "Completed",
        whole,
        fraction: `.${fraction}%`,
      };
    } else {
      centre = {
        whole: solved[focusedDef.key].toLocaleString(),
        footer: `${focusedDef.label} solved`,
      };
    }
  } else {
    centre = {
      whole: totalSolved.toLocaleString(),
      suffix:
        totalProblems > 0 ? `/${totalProblems.toLocaleString()}` : undefined,
      footer: (
        <span className="inline-flex items-center gap-1">
          <Check className="h-3 w-3 text-easy" strokeWidth={3} />
          Solved
        </span>
      ),
    };
  }

  const bottomText = `${statistics.eligibleSubmissions.toLocaleString()} eligible submissions`;

  return (
    <Card
      title="Solved problems"
      bodyClassName="flex items-center justify-center"
    >
      {/*
        One wrapper owns hover/focus, so moving from one difficulty to the next
        never passes through an "unfocused" state (that was the count flicker).
      */}
      <div
        className="flex flex-wrap items-center justify-center gap-x-20 gap-y-5"
        onPointerLeave={() => setFocus(null)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setFocus(null);
        }}
      >
        {/* ---------- gauge ---------- */}
        <div
          role="group"
          aria-label="Practice summary"
          tabIndex={0}
          onPointerEnter={() => setFocus("ring")}
          onFocus={() => setFocus("ring")}
          className="relative h-80 w-80 max-h-[calc(100vw-6rem)] max-w-[calc(100vw-6rem)] shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ink/70"
        >
          <p className="sr-only">
            {totalSolved.toLocaleString()} of {totalProblems.toLocaleString()}{" "}
            problems solved. Beginner {solved.beginner}, easy {solved.easy},
            medium {solved.medium}, hard {solved.hard}. Acceptance rate{" "}
            {acceptance === null
              ? "not available"
              : `${acceptance.toFixed(2)} percent`}{" "}
            across {statistics.eligibleSubmissions.toLocaleString()}{" "}
            submissions.
          </p>

          <svg
            viewBox="0 0 120 120"
            aria-hidden="true"
            className="h-full w-full"
          >
            <g
              transform={`rotate(${START_DEG} 60 60)`}
              fill="none"
              strokeLinecap="round"
              strokeWidth={STROKE}
            >
              {DIFFICULTIES.map(({ key, cssVar }) => {
                const focused = focusKey === key;
                const hidden = focusKey !== null && !focused;
                // The focused difficulty expands to the whole sweep; the rest fade out.
                const spec: ArcSpec = focused
                  ? { startDeg: 0, lengthDeg: SWEEP_DEG, ratio: ratios[key] }
                  : layout[key];
                const geometry = arc(spec);
                const empty = spec.lengthDeg <= 0;
                return (
                  <g
                    key={key}
                    style={{ opacity: hidden || empty ? 0 : 1 }}
                    className="transition-opacity duration-200 motion-reduce:transition-none"
                  >
                    <circle
                      cx="60"
                      cy="60"
                      r={RADIUS}
                      className="transition-[stroke-dasharray,stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none"
                      style={{
                        stroke: color(cssVar, 0.2),
                        strokeDasharray: `${geometry.track} ${CIRCUMFERENCE}`,
                        strokeDashoffset: geometry.offset,
                      }}
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={RADIUS}
                      className="transition-[stroke-dasharray,stroke-dashoffset,opacity] duration-300 ease-out motion-reduce:transition-none"
                      style={{
                        stroke: color(cssVar),
                        opacity: spec.ratio > 0 ? 1 : 0,
                        strokeDasharray: `${geometry.progress} ${CIRCUMFERENCE}`,
                        strokeDashoffset: geometry.offset,
                      }}
                    />
                  </g>
                );
              })}
            </g>
          </svg>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-3 text-center"
          >
            {centre.caption && (
              <p className="text-sm font-medium text-ink-2">{centre.caption}</p>
            )}
            <p className="flex items-baseline text-ink">
              <span className="text-5xl font-semibold tabular-nums tracking-tight">
                {centre.whole}
              </span>
              {(centre.fraction || centre.suffix) && (
                <span className="text-lg font-medium tabular-nums text-ink-2">
                  {centre.fraction ?? centre.suffix}
                </span>
              )}
            </p>
            {centre.footer && (
              <p className="mt-0.5 text-sm font-medium text-ink-2">
                {centre.footer}
              </p>
            )}
          </div>

          <p
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-[6%] text-center text-xs tabular-nums text-ink-2"
          >
            {bottomText}
          </p>
        </div>

        {/* ---------- difficulty tabs ---------- */}
        <ul
          className="flex w-36 shrink-0 flex-col gap-2"
          aria-label="Solved by difficulty"
        >
          {DIFFICULTIES.map(({ key, label, cssVar }) => {
            const total = difficultyTotals?.[key];
            const active = focusKey === key;
            return (
              <li
                key={key}
                tabIndex={0}
                onPointerEnter={() => setFocus(key)}
                onFocus={() => setFocus(key)}
                style={{
                  borderColor: active ? color(cssVar, 0.6) : undefined,
                  backgroundColor: active ? color(cssVar, 0.08) : undefined,
                }}
                className="cursor-default rounded-lg border border-line bg-canvas px-3 py-2 text-center outline-none transition-colors duration-150 hover:bg-hover focus-visible:ring-2 focus-visible:ring-ink/70 motion-reduce:transition-none"
              >
                <p
                  className="text-xs font-semibold"
                  style={{ color: color(cssVar) }}
                >
                  {label}
                </p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-ink">
                  {solved[key].toLocaleString()}
                  {total !== undefined && (
                    <span className="text-xs font-medium text-ink-2">
                      /{total.toLocaleString()}
                    </span>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  KPI tiles                                                                 */
/* -------------------------------------------------------------------------- */

function KpiGrid({ statistics }: { statistics: ProfileStatistics }) {
  const acceptance = statistics.acceptanceRatePercent;

  const items = [
    {
      label: "Global rank",
      unavailable: true,
      value: "Unranked",
      icon: Globe2,
      cssVar: "--medium",
    },
    {
      label: "Submissions",
      value: statistics.eligibleSubmissions.toLocaleString(),
      icon: Send,
      cssVar: BEGINNER_VAR,
    },
    {
      label: "Acceptance",
      value: acceptance === null ? "\u2014" : `${acceptance.toFixed(1)}%`,
      icon: Percent,
      cssVar: "--easy",
    },
    {
      label: "Active days",
      value: statistics.totalActiveDays.toLocaleString(),
      icon: CalendarDays,
      cssVar: "--easy",
    },
    {
      label: "Best streak",
      value: `${statistics.longestStreak}d`,
      icon: Flame,
      cssVar: "--hard",
    },
    {
      label: "Attempts / solve",
      unavailable: true,
      value:
        UNAVAILABLE_ARTWORK.statistics.averageAttemptsPerSolvedProblem.toFixed(
          1,
        ),
      icon: Repeat2,
      cssVar: BEGINNER_VAR,
    },
  ];

  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {items.map(({ label, value, icon: Icon, cssVar, unavailable }) => {
        const tile = (
          <div
            key={label}
            className="min-w-0 rounded-lg border bg-surface px-3.5 py-3"
            style={{
              borderColor: color(cssVar, 0.28),
              backgroundImage: `linear-gradient(135deg, ${color(cssVar, 0.14)}, transparent 65%)`,
            }}
          >
            <div className="flex items-center gap-2">
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                style={{
                  backgroundColor: color(cssVar, 0.2),
                  color: color(cssVar),
                }}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <dt className="truncate text-[11px] font-medium text-ink-2">
                {label}
              </dt>
            </div>
            <dd className="mt-2 truncate text-xl font-semibold tabular-nums tracking-tight text-ink">
              {value}
            </dd>
          </div>
        );
        return unavailable ? (
          <ComingSoonOverlay key={label} label={label} className="h-full">
            {tile}
          </ComingSoonOverlay>
        ) : (
          tile
        );
      })}
    </dl>
  );
}

/* -------------------------------------------------------------------------- */
/*  Submission outcomes: a tick meter you can scrub through the legend         */
/* -------------------------------------------------------------------------- */

const TICKS = 60;

/** Splits n ticks across values; every non-zero value gets at least one. */
function allocateTicks(values: number[], n: number): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * n);
  const out = raw.map((r, i) =>
    values[i] > 0 ? Math.max(1, Math.floor(r)) : 0,
  );
  const order = raw
    .map((r, i) => ({ i, rem: r - Math.floor(r) }))
    .sort((a, b) => b.rem - a.rem);
  let diff = n - out.reduce((a, b) => a + b, 0);
  let guard = 0;
  while (diff !== 0 && guard < 500) {
    if (diff > 0) {
      const target = order[guard % order.length];
      if (values[target.i] > 0) {
        out[target.i] += 1;
        diff -= 1;
      }
    } else {
      const index = out.indexOf(Math.max(...out));
      if (out[index] <= 1) break;
      out[index] -= 1;
      diff += 1;
    }
    guard += 1;
  }
  return out;
}

function SubmissionBreakdown({
  statistics,
}: {
  statistics: ProfileStatistics;
}) {
  const [hot, setHot] = useState<string | null>(null);

  const rows = [
    {
      key: "accepted",
      label: "Accepted",
      value: UNAVAILABLE_ARTWORK.statistics.acceptedSubmissions,
      cssVar: "--easy",
    },
    {
      key: "wrong",
      label: "Wrong answer",
      value: UNAVAILABLE_ARTWORK.statistics.wrongAnswers,
      cssVar: "--medium",
    },
    {
      key: "runtime",
      label: "Runtime error",
      value: UNAVAILABLE_ARTWORK.statistics.runtimeErrors,
      cssVar: "--hard",
    },
    {
      key: "time",
      label: "Time limit",
      value: UNAVAILABLE_ARTWORK.statistics.timeLimitExceeded,
      cssVar: BEGINNER_VAR,
    },
    {
      key: "memory",
      label: "Memory limit",
      value: UNAVAILABLE_ARTWORK.statistics.memoryLimitExceeded ?? 0,
      cssVar: MLE_VAR,
    },
  ];
  const known = rows.reduce((sum, row) => sum + row.value, 0);
  const total = Math.max(
    UNAVAILABLE_ARTWORK.statistics.totalSubmissions,
    known,
    1,
  );
  const other = Math.max(total - known, 0);
  const all =
    other > 0
      ? [...rows, { key: "other", label: "Other", value: other, cssVar: "" }]
      : rows;

  const counts = allocateTicks(
    all.map((row) => row.value),
    TICKS,
  );
  const ticks = all.flatMap((row, index) =>
    Array<string>(counts[index]).fill(row.key),
  );

  return (
    <Card title="Submission outcomes" className="flex-1">
      <div className="flex items-end justify-between gap-3">
        <p className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tabular-nums tracking-tight text-ink">
            {statistics.acceptanceRatePercent === null
              ? "\u2014"
              : `${statistics.acceptanceRatePercent.toFixed(1)}%`}
          </span>
          <span className="text-sm text-ink-2">Accepted</span>
        </p>
        <p className="text-xs tabular-nums text-ink-2">
          {statistics.eligibleSubmissions.toLocaleString()} submissions
        </p>
      </div>

      <ComingSoonOverlay label="Submission outcome distribution">
        {" "}
        <div
          className="mt-3 flex h-9 items-stretch gap-[3px]"
          role="img"
          aria-label={all.map((row) => `${row.label} ${row.value}`).join(", ")}
        >
          {ticks.map((key, index) => {
            const row = all.find((r) => r.key === key)!;
            return (
              <span
                key={index}
                className={cn(
                  "flex-1 rounded-[3px] transition-[opacity,transform] duration-150 motion-reduce:transition-none",
                  !row.cssVar && "bg-line",
                  hot === key && "scale-y-110",
                )}
                style={{
                  backgroundColor: row.cssVar ? color(row.cssVar) : undefined,
                  opacity: hot && hot !== key ? 0.18 : 1,
                }}
              />
            );
          })}
        </div>
      </ComingSoonOverlay>

      <ul
        className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5"
        onPointerLeave={() => setHot(null)}
      >
        {rows.map((row) => (
          <li
            key={row.key}
            tabIndex={row.key === "accepted" ? 0 : undefined}
            onPointerEnter={() => {
              if (row.key === "accepted") setHot(row.key);
            }}
            onFocus={() => {
              if (row.key === "accepted") setHot(row.key);
            }}
            onBlur={() => setHot(null)}
            className="min-w-0 rounded-md border border-line bg-canvas px-2.5 py-2 outline-none transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ink/70"
            style={{
              borderColor: hot === row.key ? color(row.cssVar, 0.6) : undefined,
            }}
          >
            {row.key === "accepted" ? (
              <>
                {" "}
                <p className="flex items-center gap-1.5 text-[11px] text-ink-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color(row.cssVar) }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{row.label}</span>
                </p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-ink">
                  {statistics.acceptedSubmissions.toLocaleString()}
                </p>{" "}
              </>
            ) : (
              <ComingSoonOverlay label={row.label + " breakdown"}>
                {" "}
                <p className="flex items-center gap-1.5 text-[11px] text-ink-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color(row.cssVar) }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{row.label}</span>
                </p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-ink">
                  {row.value.toLocaleString()}
                </p>
              </ComingSoonOverlay>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  Activity chart                                                            */
/* -------------------------------------------------------------------------- */

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function useDismiss(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  return ref;
}

function PillMenu({
  label,
  children,
}: {
  label: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="focus-ring inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium tabular-nums text-ink-2 hover:text-ink"
      >
        {label}
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 transition-transform",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
          {children(close)}
        </div>
      )}
    </div>
  );
}

function MenuOption({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onClick}
      className={cn(
        "block w-full rounded-md px-3.5 py-2 text-left text-sm tabular-nums transition-colors",
        selected
          ? "bg-hover text-ink"
          : "text-ink-2 hover:bg-hover/60 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

/** Rounds the axis up to a clean step so ticks read 0, 2, 4, 6 ... */
function niceAxis(max: number) {
  const rough = Math.max(max, 4) / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / pow;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * pow;
  const top = step * Math.max(1, Math.ceil(max / step));
  return {
    top,
    ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step),
  };
}

function ActivityChart({ demoYear }: { demoYear: number }) {
  const [metric, setMetric] = useState<"solved" | "submissions">("solved");
  const [mode, setMode] = useState<"day" | "month">("day");
  const [year, setYear] = useState(demoYear);
  const [month, setMonth] = useState(() => new Date().getMonth() + 1);

  const years = [demoYear - 2, demoYear - 1, demoYear];
  const barVar = metric === "solved" ? "--easy" : "--medium";

  const bars = useMemo(() => {
    const yearDays = getContributionYear(year);
    const pick = (day: ContributionDay) =>
      metric === "solved" ? day.uniqueProblemsSolved : day.acceptedSubmissions;

    if (mode === "day") {
      const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const byDate = new Map(yearDays.map((day) => [day.date, day]));
      return Array.from({ length: count }, (_, index) => {
        const date = `${year}-${String(month).padStart(2, "0")}-${String(index + 1).padStart(2, "0")}`;
        const day = byDate.get(date);
        const n = index + 1;
        return {
          label: n === 1 || n % 5 === 0 ? String(n) : "",
          tip: `${MONTHS[month - 1]} ${n}`,
          value: day ? pick(day) : 0,
        };
      });
    }

    const months = MONTHS.map((name) => ({
      label: name,
      tip: `${name} ${year}`,
      value: 0,
    }));
    yearDays.forEach((day) => {
      months[Number(day.date.slice(5, 7)) - 1].value += pick(day);
    });
    return months;
  }, [metric, mode, year, month]);

  const peak = Math.max(...bars.map((bar) => bar.value), 0);
  const total = bars.reduce((sum, bar) => sum + bar.value, 0);
  const axis = niceAxis(peak);
  const noun = metric === "solved" ? "solved" : "accepted";

  return (
    <Card
      title="Activity"
      action={
        <div className="inline-flex divide-x divide-line rounded-full border border-line bg-canvas">
          <PillMenu label={mode === "day" ? "D" : "M"}>
            {(close) => (
              <div className="w-28 p-1.5">
                {(
                  [
                    ["day", "Day"],
                    ["month", "Month"],
                  ] as const
                ).map(([value, text]) => (
                  <MenuOption
                    key={value}
                    selected={mode === value}
                    onClick={() => {
                      setMode(value);
                      close();
                    }}
                  >
                    {text}
                  </MenuOption>
                ))}
              </div>
            )}
          </PillMenu>
          <PillMenu label={mode === "day" ? `${year}-${month}` : String(year)}>
            {(close) => (
              <div className="flex">
                <div className="h-56 w-24 overflow-y-auto p-1.5">
                  {years.map((value) => (
                    <MenuOption
                      key={value}
                      selected={year === value}
                      onClick={() => {
                        setYear(value);
                        if (mode === "month") close();
                      }}
                    >
                      {value}
                    </MenuOption>
                  ))}
                </div>
                {mode === "day" && (
                  <div className="h-56 w-20 overflow-y-auto border-l border-line p-1.5">
                    {MONTHS.map((_, index) => (
                      <MenuOption
                        key={index}
                        selected={month === index + 1}
                        onClick={() => {
                          setMonth(index + 1);
                          close();
                        }}
                      >
                        {index + 1}
                      </MenuOption>
                    ))}
                  </div>
                )}
              </div>
            )}
          </PillMenu>
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-full border border-line bg-canvas p-0.5"
          role="group"
          aria-label="Activity chart metric"
        >
          {(
            [
              ["solved", "Solved"],
              ["submissions", "Submissions"],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={metric === value}
              onClick={() => setMetric(value)}
              className={cn(
                "focus-ring rounded-full px-3 py-1 text-xs font-medium",
                metric === value
                  ? "bg-active text-ink shadow-sm"
                  : "text-ink-2 hover:text-ink",
              )}
            >
              {text}
            </button>
          ))}
        </div>
        <p className="text-xs tabular-nums text-ink-2">
          <strong className="text-sm font-semibold text-ink">
            {total.toLocaleString()}
          </strong>{" "}
          {noun} · peak {peak}
        </p>
      </div>

      <div
        className="mt-4 flex gap-2"
        role="img"
        aria-label={`${total} ${noun} in ${mode === "day" ? `${MONTHS[month - 1]} ${year}` : year}`}
      >
        {/* y axis */}
        <div className="relative h-36 w-7 shrink-0" aria-hidden="true">
          {axis.ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2 text-[10px] tabular-nums text-ink-3"
              style={{ bottom: `${(tick / axis.top) * 100}%` }}
            >
              {tick}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative h-36 border-b border-line">
            {axis.ticks.slice(1).map((tick) => (
              <span
                key={tick}
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-line/60"
                style={{ bottom: `${(tick / axis.top) * 100}%` }}
              />
            ))}
            <div className="absolute inset-0 flex items-end gap-[3px]">
              {bars.map((bar, index) => {
                const pct = (bar.value / axis.top) * 100;
                return (
                  <div
                    key={index}
                    className="group relative flex h-full min-w-0 flex-1 items-end justify-center rounded-t-sm hover:bg-hover/50"
                  >
                    <span
                      className="w-full max-w-5 rounded-t-[3px]"
                      style={{
                        height: bar.value ? `max(${pct}%, 3px)` : 0,
                        backgroundImage: `linear-gradient(180deg, ${color(barVar)}, ${color(barVar, 0.6)})`,
                      }}
                    />
                    <span
                      className="pointer-events-none absolute left-1/2 z-20 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-[11px] text-ink shadow-sm group-hover:block"
                      style={{ bottom: `calc(${pct}% + 6px)` }}
                    >
                      <strong className="tabular-nums">{bar.value}</strong>{" "}
                      {noun} · {bar.tip}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-1.5 flex gap-[3px]" aria-hidden="true">
            {bars.map((bar, index) => (
              <span
                key={index}
                className="flex min-w-0 flex-1 justify-center text-[10px] leading-none text-ink-3"
              >
                <span className="whitespace-nowrap">{bar.label}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  Topics                                                                    */
/* -------------------------------------------------------------------------- */

function TopicProgressPreview({
  basePath,
  topics,
}: {
  basePath: string;
  topics: TopicStatistics[];
}) {
  return (
    <Card
      title="Topics"
      action={<InlineLink href={`${basePath}/progress`}>View all</InlineLink>}
      bodyClassName="p-0"
    >
      {topics.length === 0 ? (
        <div className="p-4">
          <EmptyProfileState
            title="No topic activity yet"
            description="Solved problems will build a topic progress history here."
          />
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {topics.map((topic) => {
            const progress =
              topic.total === null || topic.total === 0
                ? null
                : Math.min(100, Math.round((topic.solved / topic.total) * 100));
            return (
              <li
                key={topic.slug}
                className="grid grid-cols-[minmax(0,7rem)_1fr_4.5rem] items-center gap-3 px-4 py-3"
              >
                <span className="truncate text-[13px] font-medium text-ink">
                  {topic.name}
                </span>
                {progress === null ? (
                  <span
                    className="h-2 rounded-full border border-dashed border-line"
                    aria-hidden="true"
                  />
                ) : (
                  <div
                    className="h-2 overflow-hidden rounded-full bg-hover"
                    role="progressbar"
                    aria-label={`${topic.name} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                  >
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                )}
                <span className="text-right text-xs tabular-nums text-ink-2">
                  <strong className="font-semibold text-ink">
                    {topic.solved}
                  </strong>
                  {topic.total ? `/${topic.total}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  Achievements (blocks)                                                     */
/* -------------------------------------------------------------------------- */

export function AchievementIcon({
  icon,
  className = "h-5 w-5",
}: {
  icon: Achievement["icon"];
  className?: string;
}) {
  const icons = {
    sparkles: Award,
    target: Target,
    flame: Flame,
    trophy: Trophy,
    code: Code2,
    tree: GitCommitHorizontal,
    layers: Medal,
  };
  const Icon = icons[icon];
  return <Icon className={className} aria-hidden="true" />;
}

const BLOCK_TINTS = ["--easy", "--medium", BEGINNER_VAR, "--hard"];

function FeaturedAchievements({
  basePath,
  achievements,
}: {
  basePath: string;
  achievements: Achievement[];
}) {
  return (
    <Card
      title="Pinned achievements"
      action={
        <InlineLink href={`${basePath}/achievements`}>View all</InlineLink>
      }
    >
      {achievements.length === 0 ? (
        <EmptyProfileState
          title="No pinned achievements"
          description="Earn a milestone and pin it to show it here."
        />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {achievements.map((achievement, index) => {
            const tint = BLOCK_TINTS[index % BLOCK_TINTS.length];
            return (
              <div
                key={achievement.id}
                className="flex min-h-[8.5rem] flex-col rounded-lg border bg-canvas p-3"
                style={{
                  borderColor: color(tint, 0.28),
                  backgroundImage: `linear-gradient(160deg, ${color(tint, 0.12)}, transparent 60%)`,
                }}
              >
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-lg"
                  style={{
                    backgroundColor: color(tint, 0.2),
                    color: color(tint),
                  }}
                >
                  <AchievementIcon
                    icon={achievement.icon}
                    className="h-[18px] w-[18px]"
                  />
                </span>
                <h3 className="mt-2.5 text-[13px] font-semibold leading-tight text-ink">
                  {achievement.title}
                </h3>
                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-ink-2">
                  {achievement.description}
                </p>
                {achievement.earnedAt && (
                  <p className="mt-auto pt-2 text-[10px] text-ink-3">
                    {formatProfileDate(achievement.earnedAt)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  Recent activity                                                           */
/* -------------------------------------------------------------------------- */

const DIFFICULTY_TEXT = {
  easy: "text-easy",
  medium: "text-medium",
  hard: "text-hard",
};

function RecentActivity({
  basePath,
  activities,
}: {
  basePath: string;
  activities: ProfileActivity[];
}) {
  return (
    <Card
      title="Recent activity"
      action={<InlineLink href={`${basePath}/activity`}>View all</InlineLink>}
      bodyClassName="p-0"
    >
      {activities.length === 0 ? (
        <div className="p-4">
          <EmptyProfileState
            title="No public activity yet"
            description="Public achievements and solved problems will show here."
          />
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {activities.map((activity) => (
            <li
              key={activity.id}
              className="flex items-center gap-3 px-4 py-3 text-[13px]"
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                aria-hidden="true"
              />
              <p className="min-w-0 flex-1 truncate">
                <span className="text-ink-2">{activity.description}</span>{" "}
                <span className="font-medium text-ink">{activity.title}</span>
              </p>
              {activity.difficulty && (
                <span
                  className={cn(
                    "hidden shrink-0 text-xs capitalize sm:inline",
                    DIFFICULTY_TEXT[activity.difficulty],
                  )}
                >
                  {activity.difficulty}
                </span>
              )}
              {activity.language && (
                <span className="hidden shrink-0 rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-2 md:inline">
                  {activity.language}
                </span>
              )}
              <time className="shrink-0 text-xs tabular-nums text-ink-3">
                {formatProfileDate(activity.date)}
              </time>
              <ArrowUpRight
                className="h-3.5 w-3.5 shrink-0 text-ink-3"
                aria-hidden="true"
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
