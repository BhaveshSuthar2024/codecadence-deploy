import { ApiError } from "@/lib/api/api-error";
import { submissionUuid } from "../services/submission-service";
import {
  definitiveSubmissionRetry,
  submissionRetryDeadline,
  submissionRetryReason,
  submissionRetryMessage,
  validSubmissionRetryReason,
  type SubmissionRetryReason,
} from "./submission-rate-limit";
import type {
  SubmissionCreated,
  SubmissionRequest,
  SubmissionDetail,
  SubmissionStatus,
} from "../types/submission.types";

export const SUBMISSION_POLL_WINDOW_MS = 300000;
export interface SubmissionAction {
  readonly key: string;
  readonly payload: Readonly<SubmissionRequest>;
  readonly submissionId?: string;
  readonly status?: SubmissionStatus;
}
export interface SubmissionSessionState {
  action: SubmissionAction | null;
  phase:
    "idle" | "creating" | "uncertain" | "rejected" | "tracking" | "settled";
  feedback: string | null;
  paused: boolean;
  monitorSince: number;
  finishedId: string | null;
  ready: boolean;
  activityKey: string | null;
  retryAt: number | null;
  retryReason: SubmissionRetryReason | null;
}
export const emptySubmissionState: SubmissionSessionState = {
  action: null,
  phase: "idle",
  feedback: null,
  paused: false,
  monitorSince: 0,
  finishedId: null,
  ready: false,
  activityKey: null,
  retryAt: null,
  retryReason: null,
};
export function submissionErrorMessage(error: unknown): string {
  if (definitiveSubmissionRetry(error))
    return submissionRetryMessage(submissionRetryReason(error));
  if (error instanceof ApiError) {
    const code = error.details?.code;
    if (code === "SUBMISSION_ADMISSION_DISABLED")
      return "Submissions are temporarily unavailable. Your draft is saved.";
    if (code === "SUBMISSION_PROCESSING_BUDGET_UNSUPPORTED")
      return "This solution cannot be submitted under the current execution settings. Please try again later.";
    if (code === "SUBMISSION_IDEMPOTENCY_CONFLICT")
      return "This submission request conflicts with an earlier request. Submit again to create a new attempt.";
    if (error.status === 401)
      return "Your session has expired. Sign in again to continue.";
    if (error.status === 403)
      return "Your account cannot perform this action. Check your session and onboarding.";
    if (error.status === 404)
      return "This submission is unavailable or does not belong to your account.";
    if (error.status === 413)
      return "Your solution is too large to submit. Reduce its size and try again.";
    if (error.status === 400 || error.status === 422)
      return "Check that this problem and language are available and your solution is valid.";
  }
  return "The request could not be confirmed. Retry the same request to avoid a duplicate submission.";
}
export function uncertainCreation(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (error.details?.code === "SUBMISSION_ADMISSION_DISABLED") return false;
  if (definitiveSubmissionRetry(error)) return false;
  return (
    error.kind === "network" ||
    error.kind === "invalid-response" ||
    error.status === 429 ||
    error.details?.code === "SUBMISSION_CREATION_RETRYABLE" ||
    (error.status !== undefined && error.status >= 500)
  );
}
/** Owns only submission intent, never Run Code state or official test input. */
export class SubmissionSession {
  private state: SubmissionSessionState = { ...emptySubmissionState };
  private listeners = new Set<() => void>();
  constructor(
    readonly userId: string,
    readonly problemId: string,
    private readonly storage: {
      read: () => string | null;
      write: (value: string) => void;
    },
    private readonly newKey: () => string = () => crypto.randomUUID(),
  ) {}
  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private update(change: Partial<SubmissionSessionState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((fn) => fn());
  }
  private persist() {
    try {
      this.storage.write(
        JSON.stringify({
          version: 1,
          action: this.state.action,
          retryAt: this.state.retryAt,
          retryReason: this.state.retryReason,
        }),
      );
    } catch {
      /* Intent remains usable in memory if storage is unavailable. */
    }
  }
  activate() {
    if (this.state.action) {
      this.update({ ready: true });
      return;
    }
    try {
      const value = JSON.parse(this.storage.read() ?? "null"),
        a = value?.action,
        p = a?.payload;
      if (
        value?.version !== 1 ||
        !a ||
        !submissionUuid(a.key) ||
        p?.problemId !== this.problemId ||
        typeof p.sourceCode !== "string" ||
        p.sourceCode.length > 8 * 1024 * 1024 ||
        !Number.isSafeInteger(p.languageId) ||
        p.languageId <= 0 ||
        (a.submissionId !== undefined && !submissionUuid(a.submissionId)) ||
        (a.status !== undefined &&
          !["QUEUED", "RUNNING", "COMPLETED"].includes(a.status))
      )
        return;
      const action = Object.freeze({
        key: a.key,
        payload: Object.freeze({
          problemId: this.problemId,
          languageId: p.languageId,
          sourceCode: p.sourceCode,
        }),
        ...(a.submissionId
          ? { submissionId: a.submissionId, status: a.status }
          : {}),
      });
      const reason = validSubmissionRetryReason(value.retryReason)
        ? value.retryReason
        : null;
      const retryAt =
        Number.isSafeInteger(value.retryAt) &&
        value.retryAt >= 0 &&
        value.retryAt <= Date.now() + 86400000
          ? value.retryAt
          : null;
      this.update({
        action,
        activityKey: action.key,
        phase: action.submissionId
          ? action.status === "COMPLETED"
            ? "settled"
            : "tracking"
          : reason && reason !== "TEMPORARY"
            ? "rejected"
            : "uncertain",
        monitorSince: Date.now(),
        feedback: action.submissionId
          ? null
          : reason
            ? submissionRetryMessage(reason)
            : "A previous submission request is unconfirmed. Retry it safely.",
        retryAt: action.submissionId ? null : retryAt,
        retryReason: action.submissionId ? null : reason,
      });
    } catch {
      /* Ignore malformed or inaccessible browser storage. */
    } finally {
      this.update({ ready: true });
    }
  }
  get busy() {
    return (
      !this.state.ready ||
      (this.state.retryAt !== null && Date.now() < this.state.retryAt) ||
      ["creating", "uncertain", "tracking"].includes(this.state.phase)
    );
  }
  begin(payload: SubmissionRequest): SubmissionAction | null {
    if (this.busy || payload.problemId !== this.problemId) return null;
    if (
      this.state.phase === "rejected" &&
      this.state.action &&
      this.state.action.payload.languageId === payload.languageId &&
      this.state.action.payload.sourceCode === payload.sourceCode
    )
      return this.retry();
    if (!payload.sourceCode.trim()) {
      this.update({
        feedback: "Write a solution before submitting.",
        activityKey: this.newKey(),
      });
      return null;
    }
    const action = Object.freeze({
      key: this.newKey(),
      payload: Object.freeze({
        problemId: payload.problemId,
        languageId: payload.languageId,
        sourceCode: payload.sourceCode,
      }),
    });
    this.update({
      action,
      activityKey: action.key,
      phase: "creating",
      paused: false,
      feedback: null,
      monitorSince: Date.now(),
      finishedId: null,
      retryAt: null,
      retryReason: null,
    });
    this.persist();
    return action;
  }
  retry(): SubmissionAction | null {
    if (
      !["uncertain", "rejected"].includes(this.state.phase) ||
      (this.state.retryAt !== null && Date.now() < this.state.retryAt) ||
      !this.state.action ||
      this.state.action.submissionId
    )
      return null;
    this.update({
      phase: "creating",
      feedback: null,
      retryAt: null,
      retryReason: null,
    });
    this.persist();
    return this.state.action;
  }
  accepted(key: string, result: SubmissionCreated) {
    if (this.state.action?.key !== key) return;
    this.update({
      action: Object.freeze({
        ...this.state.action,
        submissionId: result.submissionId,
        status: result.status,
      }),
      phase: result.status === "COMPLETED" ? "settled" : "tracking",
      monitorSince: Date.now(),
      paused: false,
      feedback: null,
      retryAt: null,
      retryReason: null,
    });
    this.persist();
  }
  failed(key: string, error: unknown) {
    if (this.state.action?.key !== key) return;
    const retained =
      uncertainCreation(error) || definitiveSubmissionRetry(error);
    this.update({
      phase: uncertainCreation(error) ? "uncertain" : "rejected",
      feedback: submissionErrorMessage(error),
      retryAt: retained ? submissionRetryDeadline(error, Date.now()) : null,
      retryReason: retained ? submissionRetryReason(error) : null,
    });
    if (!retained) this.update({ action: null });
    this.persist();
  }
  observed(detail: SubmissionDetail): boolean {
    if (
      detail.id !== this.state.action?.submissionId ||
      detail.problem.id !== this.problemId
    )
      return false;
    const finished =
      detail.status === "COMPLETED" && this.state.finishedId !== detail.id;
    const changed = this.state.action.status !== detail.status;
    this.update({
      action: Object.freeze({ ...this.state.action, status: detail.status }),
      ...(detail.status === "COMPLETED" ? { paused: false } : {}),
      phase: detail.status === "COMPLETED" ? "settled" : "tracking",
      feedback: null,
      ...(finished ? { finishedId: detail.id } : {}),
    });
    if (changed || finished) this.persist();
    return finished;
  }
  pause(
    message = "Judging is taking longer than expected. Check status again; the result has not been changed.",
  ) {
    this.update({ paused: true, feedback: message });
  }
  notice(message: string) {
    if (this.state.feedback !== message) this.update({ feedback: message });
  }
  resume() {
    if (!this.state.action?.submissionId) return;
    this.update({ paused: false, monitorSince: Date.now(), feedback: null });
  }
}
export function submissionPollInterval(
  data: SubmissionDetail | undefined,
  paused: boolean,
  since: number,
  now = Date.now(),
): number | false {
  return paused ||
    data?.status === "COMPLETED" ||
    now - since >= SUBMISSION_POLL_WINDOW_MS
    ? false
    : 1000;
}
