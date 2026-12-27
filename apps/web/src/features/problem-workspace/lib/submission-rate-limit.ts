import { ApiError } from "@/lib/api/api-error";
import { retryDeadline } from "./run-code-contract";

export type SubmissionRetryReason =
  | "DAILY_QUOTA"
  | "COOLDOWN"
  | "CONCURRENT_EXECUTIONS"
  | "ADMISSION_NOT_READY"
  | "TEMPORARY";
const reasons: ReadonlySet<string> = new Set([
  "DAILY_QUOTA",
  "COOLDOWN",
  "CONCURRENT_EXECUTIONS",
  "ADMISSION_NOT_READY",
  "TEMPORARY",
]);
export const validSubmissionRetryReason = (
  value: unknown,
): value is SubmissionRetryReason =>
  typeof value === "string" && reasons.has(value);
export function definitiveSubmissionRetry(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    ((error.status === 429 &&
      error.details?.code === "SUBMISSION_RATE_LIMITED") ||
      (error.status === 503 &&
        error.details?.code === "SUBMISSION_ADMISSION_NOT_READY"))
  );
}
export function submissionRetryReason(error: unknown): SubmissionRetryReason {
  if (error instanceof ApiError) {
    if (
      error.status === 503 &&
      error.details?.code === "SUBMISSION_ADMISSION_NOT_READY"
    )
      return "ADMISSION_NOT_READY";
    if (
      error.status === 429 &&
      error.details?.code === "SUBMISSION_RATE_LIMITED" &&
      ["DAILY_QUOTA", "COOLDOWN", "CONCURRENT_EXECUTIONS"].includes(
        error.details.limit ?? "",
      )
    )
      return error.details.limit as SubmissionRetryReason;
  }
  return "TEMPORARY";
}
export function submissionRetryMessage(reason: SubmissionRetryReason): string {
  switch (reason) {
    case "DAILY_QUOTA":
      return "You’ve reached the daily submission limit. Try again after the UTC day resets.";
    case "COOLDOWN":
      return "Please wait before submitting again.";
    case "CONCURRENT_EXECUTIONS":
      return "You already have a submission in progress. Check its status or submission history. The retry wait does not indicate when judging will finish.";
    case "ADMISSION_NOT_READY":
      return "Submissions are not ready yet. Your draft is saved. Try again manually later.";
    default:
      return "The request could not be confirmed. Retry the same request to avoid a duplicate submission.";
  }
}
/** Reuse the pure bounded parser, not Run Code state. Honor the later valid hint. */
export function submissionRetryDeadline(
  error: unknown,
  now: number,
): number | null {
  if (!(error instanceof ApiError)) return null;
  const header = retryDeadline(error, now);
  const body = retryDeadline(
    new ApiError("", error.kind, error.status, {
      retryAfterSeconds: error.details?.retryAfterSeconds,
    }),
    now,
  );
  const values = [header, body].filter(
    (value): value is number => value !== null,
  );
  return values.length ? Math.max(...values) : null;
}
