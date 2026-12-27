"use client";
import { CheckCircle2, Clock3, AlertCircle, Loader2 } from "lucide-react";
import type {
  SubmissionDetail,
  SubmissionSummary,
} from "../../types/submission.types";
export const verdictLabels = {
  ACCEPTED: "Accepted",
  WRONG_ANSWER: "Wrong Answer",
  COMPILE_ERROR: "Compilation Error",
  RUNTIME_ERROR: "Runtime Error",
  TIME_LIMIT_EXCEEDED: "Time Limit Exceeded",
  MEMORY_LIMIT_EXCEEDED: "Memory Limit Exceeded",
  OUTPUT_LIMIT_EXCEEDED: "Output Limit Exceeded",
  INTERNAL_ERROR: "Internal Error",
  INFRASTRUCTURE_ERROR: "Infrastructure Error",
};
export const submissionLabel = (s: SubmissionSummary) =>
  s.status === "COMPLETED"
    ? s.verdict
      ? verdictLabels[s.verdict]
      : "Result unavailable"
    : s.status === "RUNNING"
      ? "Judging"
      : "Queued";
export const metricLabel = (value: number | null, unit: string) =>
  value === null ? "—" : `${value} ${unit}`;
function Output({
  label,
  value,
  truncated = false,
}: {
  label: string;
  value: string | null;
  truncated?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="text-xs text-ink-2">
        {label}
        {truncated ? " (preview truncated)" : ""}
      </p>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-hover/50 p-3 font-mono text-xs text-ink">
        {value === null ? "Unavailable" : value === "" ? "(empty)" : value}
      </pre>
    </div>
  );
}
export function SubmissionResult({ detail }: { detail: SubmissionDetail }) {
  const terminal = detail.status === "COMPLETED",
    accepted = terminal && detail.verdict === "ACCEPTED";
  const Icon = accepted
    ? CheckCircle2
    : terminal
      ? AlertCircle
      : detail.status === "RUNNING"
        ? Loader2
        : Clock3;
  const total = detail.totalTestCount,
    passed = detail.passedTestCount;
  return (
    <section className="space-y-4" aria-label="Submission result">
      <div role="status" aria-live="polite" className="flex items-start gap-3">
        <Icon
          aria-hidden="true"
          className={`mt-0.5 h-5 w-5 shrink-0 ${accepted ? "text-emerald-500" : terminal ? "text-amber-500" : "text-accent"} ${!terminal && detail.status === "RUNNING" ? "animate-spin" : ""}`}
        />
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-ink">
            {submissionLabel(detail)}
          </h3>
          <p className="mt-1 text-xs text-ink-2">
            {detail.language.name} ·{" "}
            {new Date(detail.createdAt).toLocaleString()}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 rounded-lg border border-line bg-hover/30 p-3 text-xs">
        <div>
          <p className="text-ink-2">Tests passed</p>
          <p className="mt-1 font-medium tabular-nums text-ink">
            {passed ?? "—"} / {total ?? "—"}
          </p>
        </div>
        <div>
          <p className="text-ink-2">Runtime</p>
          <p className="mt-1 tabular-nums text-ink">
            {metricLabel(detail.runtimeMs, "ms")}
          </p>
        </div>
        <div>
          <p className="text-ink-2">Memory</p>
          <p className="mt-1 tabular-nums text-ink">
            {metricLabel(detail.memoryKb, "KB")}
          </p>
        </div>
      </div>
      {total !== null && total > 0 && passed !== null && (
        <div
          role="progressbar"
          aria-label="Tests passed"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={passed}
          className="h-1.5 overflow-hidden rounded-full bg-hover"
        >
          <div
            className={`h-full rounded-full ${accepted ? "bg-emerald-500" : "bg-accent"}`}
            style={{
              width: `${Math.min(100, Math.max(0, (passed / total) * 100))}%`,
            }}
          />
        </div>
      )}
      {detail.judgeMessage && (
        <p className="rounded-md border border-line p-3 text-xs leading-relaxed text-ink-2">
          {detail.judgeMessage}
        </p>
      )}
      {detail.tests
        .filter(
          (test) => test.kind === "SAMPLE" || test.kind === "REVEAL_ON_FAIL",
        )
        .map((test) => (
          <details
            key={`${test.kind}:${test.ordinal}`}
            className="rounded-lg border border-line p-3"
          >
            <summary className="focus-ring cursor-pointer text-xs font-medium text-ink">
              {test.kind === "SAMPLE" ? "Sample" : "Test"} {test.ordinal + 1} ·{" "}
              {test.verdict === "NOT_RUN"
                ? "Not run"
                : test.verdict
                  ? verdictLabels[test.verdict]
                  : "Pending"}
            </summary>
            {test.kind === "SAMPLE" && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Output
                  label="Input"
                  value={test.input}
                  truncated={test.truncated.input}
                />
                <Output
                  label="Expected output"
                  value={test.expectedOutput}
                  truncated={test.truncated.expectedOutput}
                />
                <Output
                  label="Your output"
                  value={test.actualOutput}
                  truncated={test.truncated.actualOutput}
                />
              </div>
            )}
          </details>
        ))}
      {detail.testsTruncated && (
        <p className="text-xs text-ink-2">
          Only the first 50 permitted test previews are shown.
        </p>
      )}
      <p className="text-[11px] leading-relaxed text-ink-3">
        Hidden tests are included in the overall result. Their contents and
        individual results are private.
      </p>
    </section>
  );
}
