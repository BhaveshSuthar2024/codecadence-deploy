"use client";
import type { WorkspaceSubmission } from "../../hooks/use-submit-code";
import { SubmissionDetail } from "./submission-detail";
import { SubmissionResult } from "./submission-presentation";
import { formatRunWait } from "../../lib/run-code-contract";
export {
  SubmissionResult,
  metricLabel,
  submissionLabel,
  verdictLabels,
} from "./submission-presentation";
const button =
  "focus-ring rounded-md border border-line px-3 py-1.5 text-xs text-ink hover:bg-hover disabled:opacity-50";
export function SubmissionResultPanel({
  submission: s,
}: {
  submission: WorkspaceSubmission;
}) {
  return (
    <div className="space-y-4 py-1">
      {s.selectedId &&
        (s.currentId || s.state.action) &&
        s.selectedId !== s.currentId && (
          <button type="button" className={button} onClick={s.showCurrent}>
            {s.currentId
              ? "Back to current submission"
              : "Back to pending request"}
          </button>
        )}
      {s.feedback && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-line bg-hover/40 p-3 text-xs leading-relaxed text-ink-2"
        >
          <p>{s.feedback}</p>
          {(s.state.phase === "uncertain" ||
            (s.state.phase === "rejected" && s.state.action)) && (
            <button
              type="button"
              className={button}
              onClick={s.retry}
              disabled={(s.retryRemainingSeconds ?? 0) > 0}
            >
              Retry same request
            </button>
          )}
          {(s.retryRemainingSeconds ?? 0) > 0 && (
            <p role="timer" aria-live="off">
              Retry available in {formatRunWait(s.retryRemainingSeconds)}. Retry
              manually when ready.
            </p>
          )}
          {s.selectedId && (
            <button type="button" className={button} onClick={s.resume}>
              Check status again
            </button>
          )}
        </div>
      )}
      {s.state.phase === "creating" && !s.detail && (
        <p role="status" className="text-sm text-ink-2">
          Submitting your solution…
        </p>
      )}
      {s.loading && (
        <p role="status" className="text-sm text-ink-2">
          Loading submission…
        </p>
      )}
      {s.detail ? (
        s.userId ? (
          <SubmissionDetail
            key={s.userId + ":" + s.detail.id}
            userId={s.userId}
            id={s.detail.id}
            initialDetail={s.detail}
            context="embedded"
            sourceInitiallyOpen={false}
          />
        ) : (
          <SubmissionResult detail={s.detail} />
        )
      ) : (
        !s.loading &&
        !s.feedback &&
        s.state.phase !== "creating" && (
          <p className="py-8 text-center text-sm text-ink-2">
            Submit your solution to judge it against the problem tests.
          </p>
        )
      )}
    </div>
  );
}
