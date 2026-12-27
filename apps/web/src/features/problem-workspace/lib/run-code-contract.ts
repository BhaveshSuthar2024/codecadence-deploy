import { ApiError } from "../../../lib/api/api-error";
import type {
  ExecutionResponse,
  ExecutionResult,
  ExecutionStartResponse,
} from "../types/workspace.types";

const statuses = [
  "COMPLETED",
  "COMPILATION_ERROR",
  "TIME_LIMIT_EXCEEDED",
  "MEMORY_LIMIT_EXCEEDED",
  "RUNTIME_ERROR",
  "OUTPUT_LIMIT_EXCEEDED",
  "INFRASTRUCTURE_ERROR",
];
const states = ["QUEUED", "RUNNING", "COMPLETED", "FAILED"];
const maxRetrySeconds = 86_400;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function metric(value: unknown) {
  return (
    value === null || (typeof value === "number" && Number.isFinite(value))
  );
}

function result(value: unknown): value is ExecutionResult {
  return (
    record(value) &&
    typeof value.status === "string" &&
    statuses.includes(value.status) &&
    typeof value.stdout === "string" &&
    typeof value.stderr === "string" &&
    typeof value.compilationOutput === "string" &&
    metric(value.executionTimeMs) &&
    metric(value.memoryKb)
  );
}

export function isStartResponse(
  value: unknown,
): value is ExecutionStartResponse {
  return (
    record(value) &&
    typeof value.executionId === "string" &&
    value.executionId.length > 0 &&
    value.state === "QUEUED"
  );
}

export function isStatusResponse(value: unknown): value is ExecutionResponse {
  return (
    record(value) &&
    typeof value.executionId === "string" &&
    typeof value.state === "string" &&
    states.includes(value.state) &&
    (value.result === undefined || result(value.result)) &&
    (value.state !== "COMPLETED" || result(value.result)) &&
    (value.error === undefined ||
      (record(value.error) && typeof value.error.message === "string"))
  );
}

export function retryDeadline(error: ApiError, now: number): number | null {
  const header = error.details?.retryAfter?.trim();
  if (header && /^\d+$/.test(header)) {
    const seconds = Number(header);
    if (seconds <= maxRetrySeconds) return now + seconds * 1000;
  }
  if (
    header &&
    /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(
      header,
    )
  ) {
    const until = Date.parse(header);
    if (Number.isFinite(until) && until - now <= maxRetrySeconds * 1000)
      return Math.max(now, until);
  }
  const seconds = error.details?.retryAfterSeconds;
  return typeof seconds === "number" &&
    Number.isSafeInteger(seconds) &&
    seconds > 0 &&
    seconds <= maxRetrySeconds
    ? now + seconds * 1000
    : null;
}

const rateMessages: Record<string, string> = {
  COOLDOWN: "Wait a few seconds before running code again.",
  HOURLY_QUOTA:
    "You’ve reached the limit of 100 runs per UTC hour. Try again after the hour changes.",
  DAILY_QUOTA:
    "You’ve reached the limit of 10 runs per UTC day. Try again after the UTC day changes.",
  CONCURRENT_EXECUTIONS:
    "You have three outstanding runs. Check their status or wait before trying again.",
};

export function rateLimitMessage(error: ApiError) {
  const limit = error.details?.limit;
  return error.details?.code === "EXECUTION_RATE_LIMITED" &&
    limit &&
    Object.hasOwn(rateMessages, limit)
    ? rateMessages[limit]
    : "Too many Run Code requests. Wait before trying again.";
}

export function isTemporary(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.kind === "network" || error.status === 503)
  );
}

export function formatRunWait(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = String(seconds % 60).padStart(2, "0");
  return minutes < 60
    ? `${minutes}:${remainder}`
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${remainder}`;
}
