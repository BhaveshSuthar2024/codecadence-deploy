"use client";
import Link from "next/link";
import { Select } from "@/components/ui/select";
import { ComingSoonOverlay } from "./coming-soon-overlay";
import { UNAVAILABLE_ARTWORK } from "../data/profile-fixtures";
import type {
  ProfileStatistics,
  SubmissionVerdict,
} from "../types/profile.types";
import { useEffect, useState, type MouseEvent } from "react";
import {
  submissionPageCount,
  submissionPageSizes,
  historyNeedsReset,
} from "../utils/submission-pagination";
import { controlStyles } from "@/components/ui/control";
import { useProfileSubmissions } from "../hooks/use-profile";
import {
  difficultyColors,
  difficultyLabels,
  formatProfileDate,
  verdictLabels,
} from "../utils/profile-utils";
import {
  EmptyProfileState,
  InlineLink,
  ProfilePanel,
  ProfileRequestError,
  ProfileSection,
} from "./profile-primitives";

type HistoryProps = {
  username: string;
  timezone: string;
  limit?: number;
  previewHref?: string;
  statistics?: ProfileStatistics;
  ownerUserId?: string;
};
export function ProfileActivity(props: HistoryProps) {
  return (
    <ProfileActivityContent
      key={`${props.username.toLowerCase()}:${props.ownerUserId ?? "public"}:${props.limit ?? 6}`}
      {...props}
    />
  );
}
function ProfileActivityContent({
  username,
  timezone,
  limit = 6,
  previewHref,
  statistics,
  ownerUserId,
}: {
  username: string;
  timezone: string;
  limit?: number;
  previewHref?: string;
  statistics?: ProfileStatistics;
  ownerUserId?: string;
}) {
  const [pageSize, setPageSize] = useState(limit);
  const [navigation, setNavigation] = useState<{
    cursors: (string | undefined)[];
    baselineTotal?: number;
  }>({ cursors: [undefined] });
  const cursors = navigation.cursors;
  const [notice, setNotice] = useState<string | null>(null);
  const query = useProfileSubmissions(
    username,
    pageSize,
    cursors[cursors.length - 1],
    ownerUserId,
  );
  const total = query.data?.totalEligibleSubmissions;
  const pages =
    typeof total === "number" ? submissionPageCount(total, pageSize) : null;
  const resetNeeded =
    total !== undefined &&
    pages !== null &&
    !!query.data &&
    historyNeedsReset(
      cursors.length,
      navigation.baselineTotal,
      total,
      pages,
      query.data.items.length,
    );
  useEffect(() => {
    if (resetNeeded) {
      setNavigation({ cursors: [undefined] });
      setNotice("History changed. Returned to the first page.");
    }
  }, [resetNeeded]);
  function rowClick(event: MouseEvent<HTMLTableRowElement>) {
    if (
      (event.target as HTMLElement).closest("a,button,select") ||
      window.getSelection()?.toString()
    )
      return;
    event.currentTarget
      .querySelector<HTMLAnchorElement>("a[data-submission-detail]")
      ?.click();
  }
  const history = (
    <ProfileSection
      title={previewHref ? "Recent submissions" : "Submission history"}
      description="Eligible submissions on published problems."
      action={
        previewHref ? (
          <InlineLink href={previewHref}>View history</InlineLink>
        ) : undefined
      }
    >
      <ProfilePanel className="overflow-hidden">
        {!previewHref && <UnavailableSubmissionFilters />}
        {query.isError ? (
          <ProfileRequestError
            message="Couldn’t load submissions."
            retry={() => void query.refetch()}
          />
        ) : !query.data || resetNeeded ? (
          <p role="status" className="p-6 text-sm text-ink-2">
            Loading submissions…
          </p>
        ) : query.data.items.length === 0 ? (
          <EmptyProfileState
            title="No eligible submissions yet"
            description="Completed submissions on published problems will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
              <thead className="border-b border-line bg-canvas text-[11px] uppercase tracking-wide text-ink-2">
                <tr>
                  {[
                    "Problem",
                    "Difficulty",
                    "Language",
                    "Verdict",
                    "Submitted",
                  ].map((label) => (
                    <th
                      key={label}
                      scope="col"
                      className={
                        label === "Submitted"
                          ? "px-4 py-3 text-right"
                          : label === "Problem"
                            ? "px-4 py-3"
                            : "px-3 py-3"
                      }
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {query.data.items.map((submission, index) => (
                  <tr
                    key={
                      ("id" in submission
                        ? String(submission.id)
                        : submission.createdAt) +
                      ":" +
                      index
                    }
                    onClick={
                      ownerUserId && "id" in submission ? rowClick : undefined
                    }
                    className={
                      ownerUserId ? "cursor-pointer hover:bg-hover" : undefined
                    }
                  >
                    <th scope="row" className="px-4 py-3 font-medium">
                      <Link
                        href={
                          ownerUserId && "id" in submission
                            ? `/submissions/${encodeURIComponent(String(submission.id))}`
                            : `/problems/${encodeURIComponent(submission.problem.slug)}`
                        }
                        data-submission-detail={
                          ownerUserId && "id" in submission ? true : undefined
                        }
                        className="focus-ring break-words rounded hover:underline"
                      >
                        {submission.problem.title}
                      </Link>
                    </th>
                    <td
                      className={`px-3 py-3 ${difficultyColors[submission.problem.difficulty]}`}
                    >
                      {difficultyLabels[submission.problem.difficulty]}
                    </td>
                    <td className="px-3 py-3 text-ink-2">
                      {submission.language.name}
                    </td>
                    <td
                      className={`px-3 py-3 ${verdictColor(submission.verdict)}`}
                    >
                      {verdictLabels[submission.verdict]}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-xs text-ink-2">
                      <time dateTime={submission.createdAt}>
                        {formatProfileDate(submission.createdAt, {
                          timeZone: timezone,
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!previewHref && (
          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-ink-2">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                Rows per page
                <Select
                  aria-label="Rows per page"
                  value={String(pageSize)}
                  disabled={query.isFetching}
                  onChange={(event) => {
                    const size = Number(event.target.value);
                    if (
                      submissionPageSizes.includes(
                        size as (typeof submissionPageSizes)[number],
                      )
                    ) {
                      setPageSize(size);
                      setNavigation({ cursors: [undefined] });
                      setNotice(null);
                    }
                  }}
                >
                  {submissionPageSizes.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </Select>
              </label>
              <span aria-live="polite">
                {query.isError
                  ? "Page totals unavailable"
                  : pages === null || resetNeeded
                    ? "Loading page totals..."
                    : `Page ${total === 0 ? 0 : cursors.length} of ${pages} · ${total} eligible submissions`}
              </span>
              {notice && <span role="status">{notice}</span>}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className={controlStyles({ className: "h-8" })}
                disabled={cursors.length === 1 || query.isFetching}
                onClick={() =>
                  setNavigation((current) => ({
                    ...current,
                    cursors: current.cursors.slice(0, -1),
                  }))
                }
              >
                Previous
              </button>
              <button
                type="button"
                className={controlStyles({ className: "h-8" })}
                disabled={
                  !query.data?.nextCursor ||
                  query.isFetching ||
                  query.isError ||
                  resetNeeded ||
                  (pages !== null && cursors.length >= pages)
                }
                onClick={() => {
                  const next = query.data?.nextCursor;
                  if (next)
                    setNavigation((current) => ({
                      cursors: [...current.cursors, next],
                      baselineTotal: current.baselineTotal ?? total,
                    }));
                }}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </ProfilePanel>
    </ProfileSection>
  );
  if (previewHref) return history;
  return (
    <div className="space-y-7">
      {statistics && (
        <ProfileSection
          title="Activity summary"
          description="Public activity excludes private submission details."
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Summary
              label="Submission attempts"
              value={statistics.eligibleSubmissions}
            />
            <Summary
              label="Accepted submissions"
              value={statistics.acceptedSubmissions}
            />
            <Summary label="Active days" value={statistics.totalActiveDays} />
            <ComingSoonOverlay label="Recent public events">
              <Summary
                label="Recent public events"
                value={UNAVAILABLE_ARTWORK.activities.length}
              />
            </ComingSoonOverlay>
          </div>
        </ProfileSection>
      )}
      {history}
      <UnavailablePublicActivity />
    </div>
  );
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <ProfilePanel className="p-3.5">
      <p className="text-xs text-ink-2">{label}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums">
        {value.toLocaleString()}
      </p>
    </ProfilePanel>
  );
}

function verdictColor(verdict: SubmissionVerdict) {
  if (verdict === "ACCEPTED") return "font-medium text-easy";
  return verdict === "WRONG_ANSWER" || verdict === "TIME_LIMIT_EXCEEDED"
    ? "text-medium"
    : "text-hard";
}

function UnavailableSubmissionFilters() {
  const range = "all",
    verdict = "",
    language = "",
    difficulty = "",
    languages = UNAVAILABLE_ARTWORK.languages.map((item) => item.name);
  const VERDICTS = Object.values(verdictLabels);
  const updateParams = (patch: Record<string, string>) => {
    void patch;
  };
  return (
    <ComingSoonOverlay label="Submission filters">
      {" "}
      <div className="flex flex-wrap gap-2 border-b border-line p-3">
        <label className="sr-only" htmlFor="activity-date-range">
          Date range
        </label>
        <Select
          id="activity-date-range"
          aria-label="Date range"
          value={range}
          onChange={(event) => updateParams({ range: event.target.value })}
        >
          <option value="all">All time</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </Select>
        <label className="sr-only" htmlFor="activity-verdict">
          Verdict
        </label>
        <Select
          id="activity-verdict"
          aria-label="Verdict"
          value={verdict}
          onChange={(event) => updateParams({ verdict: event.target.value })}
        >
          <option value="">All verdicts</option>
          {VERDICTS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </Select>
        <label className="sr-only" htmlFor="activity-language">
          Language
        </label>
        <Select
          id="activity-language"
          aria-label="Language"
          value={language}
          onChange={(event) => updateParams({ language: event.target.value })}
        >
          <option value="">All languages</option>
          {languages.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </Select>
        <label className="sr-only" htmlFor="activity-difficulty">
          Difficulty
        </label>
        <Select
          id="activity-difficulty"
          aria-label="Difficulty"
          value={difficulty}
          onChange={(event) => updateParams({ difficulty: event.target.value })}
        >
          <option value="">All difficulties</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </Select>
      </div>
    </ComingSoonOverlay>
  );
}
function UnavailablePublicActivity() {
  const activities = UNAVAILABLE_ARTWORK.activities;
  return (
    <ComingSoonOverlay label="Public activity timeline">
      {" "}
      <ProfileSection
        title="Public activity"
        description="A small timeline of public milestones and solved problems."
      >
        {activities.length === 0 ? (
          <EmptyProfileState
            title="No public activity yet"
            description="Public activity will appear here as progress is shared."
          />
        ) : (
          <ProfilePanel className="divide-y divide-line">
            {activities.map((activity) => (
              <div
                key={activity.id}
                className="flex items-start gap-3 px-4 py-3 first:pt-4 last:pb-4"
              >
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px]">
                    <span className="text-ink-2">{activity.description}</span>{" "}
                    <span className="font-medium">{activity.title}</span>
                  </p>
                  {activity.difficulty && (
                    <p className="mt-1 text-xs text-ink-2">
                      <span className="capitalize">{activity.difficulty}</span>
                      {activity.language && ` · ${activity.language}`}
                    </p>
                  )}
                </div>
                <time
                  dateTime={activity.date}
                  className="shrink-0 text-xs text-ink-2"
                >
                  {formatProfileDate(activity.date)}
                </time>
              </div>
            ))}
          </ProfilePanel>
        )}
      </ProfileSection>
    </ComingSoonOverlay>
  );
}
