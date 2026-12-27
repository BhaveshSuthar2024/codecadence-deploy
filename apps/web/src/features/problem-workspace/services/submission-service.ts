import { apiRequest } from "@/lib/api/client";
import { ApiError } from "@/lib/api/api-error";
import type {
  SubmissionRequest,
  SubmissionCreated,
  SubmissionStatus,
  SubmissionVerdict,
  SubmissionSummary,
  SubmissionDetail,
  SubmissionTest,
  SubmissionHistoryPage,
} from "../types/submission.types";

const statuses = new Set<unknown>(["QUEUED", "RUNNING", "COMPLETED"]);
const verdicts = new Set<unknown>([
  "ACCEPTED",
  "WRONG_ANSWER",
  "COMPILE_ERROR",
  "RUNTIME_ERROR",
  "TIME_LIMIT_EXCEEDED",
  "MEMORY_LIMIT_EXCEEDED",
  "OUTPUT_LIMIT_EXCEEDED",
  "INTERNAL_ERROR",
  "INFRASTRUCTURE_ERROR",
]);
export const submissionUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
function invalid(): never {
  throw new ApiError(
    "The submission response could not be verified.",
    "invalid-response",
  );
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== "string") return invalid();
  return value;
}
function number(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) return invalid();
  return value as number;
}
const metric = (value: unknown) => (value === null ? null : number(value));
function timestamp(value: unknown) {
  const str = text(value);
  if (!Number.isFinite(Date.parse(str))) return invalid();
  return str;
}
function summary(value: unknown): SubmissionSummary {
  const r = record(value),
    p = record(r.problem),
    l = record(r.language);
  if (
    !submissionUuid(r.id) ||
    !submissionUuid(p.id) ||
    !statuses.has(r.status) ||
    (r.verdict !== null && !verdicts.has(r.verdict))
  )
    return invalid();
  return {
    id: r.id,
    problem: {
      id: p.id,
      number: number(p.number),
      slug: text(p.slug),
      title: text(p.title),
    },
    language: {
      id: number(l.id),
      slug: text(l.slug),
      name: text(l.name),
      version: text(l.version),
    },
    status: r.status as SubmissionStatus,
    verdict:
      r.status === "COMPLETED" ? (r.verdict as SubmissionVerdict | null) : null,
    passedTestCount: metric(r.passedTestCount),
    totalTestCount: metric(r.totalTestCount),
    runtimeMs: metric(r.runtimeMs),
    memoryKb: metric(r.memoryKb),
    createdAt: timestamp(r.createdAt),
    judgedAt: r.judgedAt === null ? null : timestamp(r.judgedAt),
  };
}
function detail(value: unknown, includeSource: boolean): SubmissionDetail {
  const r = record(value),
    base = summary(r);
  if (!Array.isArray(r.tests)) return invalid();
  const tests = r.tests.slice(0, 50).flatMap<SubmissionTest>((raw: unknown) => {
    const t = record(raw);
    if (t.kind !== "SAMPLE" && t.kind !== "REVEAL_ON_FAIL") return [];
    const ordinal = number(t.ordinal);
    const verdict =
      t.verdict === null || t.verdict === "NOT_RUN" || verdicts.has(t.verdict)
        ? (t.verdict as SubmissionVerdict | "NOT_RUN" | null)
        : invalid();
    if (t.kind === "REVEAL_ON_FAIL")
      return base.status === "COMPLETED" &&
        verdict &&
        verdict !== "NOT_RUN" &&
        verdict !== "ACCEPTED"
        ? [{ kind: "REVEAL_ON_FAIL", ordinal, verdict }]
        : [];
    const bounded = (value: unknown) =>
      Array.from(text(value)).slice(0, 8192).join("");
    const flags = record(t.truncated);
    return [
      {
        kind: "SAMPLE",
        ordinal,
        verdict,
        input: bounded(t.input),
        expectedOutput: bounded(t.expectedOutput),
        actualOutput: t.actualOutput === null ? null : bounded(t.actualOutput),
        runtimeMs: metric(t.runtimeMs),
        memoryKb: metric(t.memoryKb),
        truncated: {
          input: flags.input === true,
          expectedOutput: flags.expectedOutput === true,
          actualOutput: flags.actualOutput === true,
        },
      },
    ];
  });
  return {
    ...base,
    judgeMessage:
      typeof r.judgeMessage === "string" &&
      [
        "Judging could not finish within its processing window.",
        "Judging could not complete. Please try again later.",
      ].includes(r.judgeMessage)
        ? r.judgeMessage
        : null,
    tests,
    testsTruncated: r.testsTruncated === true,
    ...(includeSource && typeof r.sourceCode === "string"
      ? { sourceCode: r.sourceCode }
      : {}),
  };
}
async function boundedRequest<T>(
  path: string,
  options: Parameters<typeof apiRequest>[1],
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(abort, 15000);
  try {
    return await apiRequest<T>(path, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
export async function createSubmission(
  payload: SubmissionRequest,
  key: string,
  signal?: AbortSignal,
): Promise<SubmissionCreated> {
  const r = record(
    await boundedRequest<unknown>(
      "/submissions",
      {
        method: "POST",
        headers: { "Idempotency-Key": key },
        body: {
          problemId: payload.problemId,
          languageId: payload.languageId,
          sourceCode: payload.sourceCode,
        },
      },
      signal,
    ),
  );
  if (
    !submissionUuid(r.submissionId) ||
    !statuses.has(r.status) ||
    typeof r.replayed !== "boolean"
  )
    return invalid();
  return {
    submissionId: r.submissionId,
    status: r.status as SubmissionStatus,
    replayed: r.replayed,
  };
}
export async function getSubmission(
  id: string,
  signal?: AbortSignal,
  includeSource = false,
): Promise<SubmissionDetail> {
  const r = detail(
    await boundedRequest<unknown>(
      `/submissions/${encodeURIComponent(id)}${includeSource ? "?includeSource=true" : ""}`,
      { cache: "no-store" },
      signal,
    ),
    includeSource,
  );
  if (r.id !== id) return invalid();
  return r;
}
export async function getSubmissionHistory(
  problemId?: string,
  cursor?: string | null,
  signal?: AbortSignal,
): Promise<SubmissionHistoryPage> {
  const path = problemId
    ? `/problems/${encodeURIComponent(problemId)}/submissions`
    : "/submissions";
  const params = new URLSearchParams({ limit: "20" });
  if (cursor) params.set("cursor", cursor);
  const r = record(
    await boundedRequest<unknown>(`${path}?${params}`, {}, signal),
  );
  if (
    !Array.isArray(r.items) ||
    r.items.length > 50 ||
    !(
      r.nextCursor === null ||
      (typeof r.nextCursor === "string" && r.nextCursor.length <= 1024)
    )
  )
    return invalid();
  return { items: r.items.map(summary), nextCursor: r.nextCursor };
}
export const submissionKeys = {
  all: ["submissions"] as const,
  historyRoot: (userId: string) => ["submissions", userId, "history"] as const,
  history: (userId: string, problemId?: string) =>
    ["submissions", userId, "history", problemId ?? "all"] as const,
  detail: (userId: string, id: string, source = false) =>
    ["submissions", userId, "detail", id, source] as const,
};
