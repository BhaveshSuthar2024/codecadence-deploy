"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/api-error";
import { controlStyles } from "@/components/ui/control";
import { ComingSoonOverlay } from "@/features/profile/components/coming-soon-overlay";
import { useSubmissionDetail } from "../../hooks/use-submission-detail";
import { submissionUuid } from "../../services/submission-service";
import type { SubmissionDetail as SubmissionDetailData } from "../../types/submission.types";
import { SubmissionResult, submissionLabel } from "./submission-presentation";
import { SubmissionSource } from "./submission-source";

export function SubmissionDetail({
  userId,
  id,
  context,
  initialDetail,
  problemId,
  ownerName,
  sourceInitiallyOpen = true,
  onBack,
  onClose,
  onStatus,
}: {
  userId: string;
  id: string;
  context: "page" | "embedded";
  initialDetail?: SubmissionDetailData;
  problemId?: string;
  ownerName?: string;
  sourceInitiallyOpen?: boolean;
  onBack?: () => void;
  onClose?: () => void;
  onStatus?: (id: string, label: string) => void;
}) {
  const [showSource, setShowSource] = useState(sourceInitiallyOpen);
  const query = useSubmissionDetail(userId, id, showSource, problemId);
  const detail = initialDetail ?? (query.isError ? undefined : query.data);
  useEffect(() => {
    if (detail) onStatus?.(detail.id, submissionLabel(detail));
  }, [detail, onStatus]);
  const controls = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {onBack ? (
        <button type="button" onClick={onBack} className={controlStyles()}>
          Back to all submissions
        </button>
      ) : context === "page" ? (
        <Link href="/profile/activity" className={controlStyles()}>
          Back to all submissions
        </Link>
      ) : null}
      {onClose && (
        <button type="button" onClick={onClose} className={controlStyles()}>
          Close detail
        </button>
      )}
    </div>
  );
  if (!submissionUuid(id))
    return (
      <div className="space-y-4">
        {controls}
        <SubmissionDetailError
          error={new ApiError("Submission not found.", "http", 404)}
          retry={() => void query.checkAgain()}
        />
      </div>
    );
  if (showSource && query.isError)
    return (
      <div className="space-y-4">
        {controls}
        <SubmissionDetailError
          error={query.error}
          retry={() => void query.checkAgain()}
        />
      </div>
    );
  if (!detail)
    return (
      <div className="space-y-4">
        {controls}
        <p role="status" className="p-4 text-sm text-ink-2">
          Loading submission…
        </p>
      </div>
    );
  return (
    <article
      aria-label={
        context === "page"
          ? "Submission detail page"
          : "Embedded submission detail"
      }
      className="min-w-0 space-y-4"
    >
      {controls}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href={`/problems/${encodeURIComponent(detail.problem.slug)}`}
            className="focus-ring break-words rounded text-base font-semibold hover:underline"
          >
            {detail.problem.title}
          </Link>
          {ownerName && (
            <p className="mt-1 text-xs text-ink-2">Submitted by {ownerName}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void query.checkAgain()}
          disabled={!showSource || query.isFetching}
          className={controlStyles()}
        >
          Check status again
        </button>
      </div>
      <SubmissionResult detail={detail} />
      {(detail.verdict === "COMPILE_ERROR" ||
        detail.verdict === "RUNTIME_ERROR") && (
        <p className="text-xs text-ink-2">
          {detail.verdict === "COMPILE_ERROR" ? "Compiler" : "Runtime"}{" "}
          diagnostics are not provided by the current authorized API.
        </p>
      )}
      <button
        type="button"
        className={controlStyles()}
        onClick={() => setShowSource((value) => !value)}
      >
        {showSource ? "Hide submitted source" : "View submitted source"}
      </button>
      {showSource &&
        (query.isPending ? (
          <p role="status" className="text-xs text-ink-2">
            Loading submitted source…
          </p>
        ) : typeof query.data?.sourceCode === "string" ? (
          <SubmissionSource
            code={query.data.sourceCode}
            language={detail.language.slug}
            userId={userId}
            id={id}
          />
        ) : (
          <p className="text-xs text-ink-2">Submitted source is unavailable.</p>
        ))}
      <details
        open={context === "page"}
        className="rounded-lg border border-line p-3"
      >
        <summary className="focus-ring cursor-pointer text-sm font-medium">
          Performance and notes
        </summary>
        <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
          <UnavailablePerformance metric="Runtime" />
          <UnavailablePerformance metric="Memory" />
          <ComingSoonOverlay label="Submission notes" className="sm:col-span-2">
            <div className="rounded-lg border border-line bg-surface p-4">
              <h3 className="text-sm font-semibold">Submission notes</h3>
              <textarea
                disabled
                aria-label="Unavailable submission notes"
                placeholder="Submission notes"
                className="mt-3 h-24 w-full resize-none rounded border border-line bg-canvas p-3 text-sm"
              />
            </div>
          </ComingSoonOverlay>
        </div>
      </details>
    </article>
  );
}
function UnavailablePerformance({ metric }: { metric: string }) {
  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
      <h3 className="text-sm font-semibold">{metric} performance</h3>
      <ComingSoonOverlay label={`${metric} percentile`}>
        <p className="text-sm text-ink-2">Beats —%</p>
      </ComingSoonOverlay>
      <ComingSoonOverlay label={`${metric} performance distribution`}>
        <div className="relative h-32 rounded border border-line bg-canvas">
          <svg
            aria-label="Unavailable distribution"
            className="h-full w-full"
            viewBox="0 0 240 100"
          >
            <path
              d="M20 10V85H230 M20 35H230 M20 60H230"
              fill="none"
              stroke="currentColor"
              className="text-line"
            />
          </svg>
        </div>
      </ComingSoonOverlay>
    </div>
  );
}
export function SubmissionDetailError({
  error,
  retry,
}: {
  error: Error;
  retry: () => void;
}) {
  const status = error instanceof ApiError ? error.status : undefined;
  const message =
    status === 404
      ? "Submission not found."
      : status === 401
        ? "Your session has expired. Please sign in again."
        : status === 403
          ? "Complete onboarding to view your submission."
          : "Couldn’t load this submission. Please try again.";
  return (
    <div
      role="alert"
      className="space-y-3 rounded-lg border border-line bg-surface p-5 text-sm text-ink-2"
    >
      <p>{message}</p>
      {status === 401 ? (
        <Link href="/login" className={controlStyles()}>
          Sign in
        </Link>
      ) : (
        status !== 404 && (
          <button type="button" onClick={retry} className={controlStyles()}>
            Retry
          </button>
        )
      )}
    </div>
  );
}
