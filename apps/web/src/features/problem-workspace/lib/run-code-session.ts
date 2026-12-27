import { ApiError } from "../../../lib/api/api-error";
import type {
  ExecutionResponse,
  RunExecutionRequest,
} from "../types/workspace.types";
import {
  isStartResponse,
  isStatusResponse,
  isTemporary,
  rateLimitMessage,
  retryDeadline,
} from "./run-code-contract";

const cooldownMs = 5_000;
const pollIntervalMs = 1_000;
const initialPollDelayMs = 250;
const waitMs = 60_000;
const maxStoredWaitMs = 86_400_000;
// Stay inside the backend's seven-day retention window even if a replay is
// attempted from an unusually long-lived workspace session.
const retryLifetimeMs = 86_400_000;

export interface RunFeedback {
  title: string;
  message: string;
  action?: "retry" | "recheck";
  dismissible?: boolean;
}

export interface RunView {
  phase: "idle" | "submitting" | "running";
  execution: ExecutionResponse | null;
  feedback: RunFeedback | null;
}

export interface RunControl {
  phase: RunView["phase"];
  remainingSeconds: number;
  disabled: boolean;
}

interface Transport {
  start: (
    request: RunExecutionRequest,
    key: string,
    signal: AbortSignal,
  ) => Promise<unknown>;
  status: (id: string, signal: AbortSignal) => Promise<unknown>;
}

interface Operation {
  scope: string;
  controller: AbortController;
  deadline: number;
  timer: ReturnType<typeof setTimeout>;
}

interface Attempt {
  key: string;
  request: Readonly<RunExecutionRequest>;
  startedAt: number;
}

const emptyView: RunView = { phase: "idle", execution: null, feedback: null };

function outstanding(execution: ExecutionResponse | null) {
  return execution?.state === "QUEUED" || execution?.state === "RUNNING";
}

function delay(signal: AbortSignal, ms = pollIntervalMs) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

export class RunCodeSession {
  private readonly views = new Map<string, RunView>();
  private readonly attempts = new Map<string, Attempt>();
  private readonly listeners = new Set<() => void>();
  private revision = 0;
  private enabled = false;
  private scope: string | undefined;
  private blockedUntil = 0;
  private clock: ReturnType<typeof setTimeout> | undefined;
  private post: Operation | undefined;
  private poll: Operation | undefined;

  constructor(
    private readonly transport: Transport,
    private readonly canReplay: boolean,
    private readonly saveDeadline: (until: number) => void,
    private readonly newKey: () => string = () =>
      globalThis.crypto.randomUUID(),
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.revision;

  view(scope: string) {
    return this.views.get(scope) ?? emptyView;
  }

  control(scope: string): RunControl {
    const view = this.view(scope);
    const remainingSeconds = Math.max(
      0,
      Math.ceil((this.blockedUntil - Date.now()) / 1000),
    );
    return {
      phase: this.post
        ? "submitting"
        : view.phase === "running"
          ? "running"
          : "idle",
      remainingSeconds,
      disabled:
        !this.enabled ||
        this.scope !== scope ||
        !!this.post ||
        !!this.poll ||
        !!remainingSeconds ||
        this.attempts.has(scope) ||
        outstanding(view.execution),
    };
  }

  activate(storedDeadline: number) {
    this.enabled = true;
    const now = Date.now();
    if (
      Number.isSafeInteger(storedDeadline) &&
      storedDeadline > now &&
      storedDeadline - now <= maxStoredWaitMs
    ) {
      this.blockedUntil = storedDeadline;
    }
    this.refreshTime();
  }

  deactivate() {
    this.enabled = false;
    clearTimeout(this.clock);
    for (const operation of [this.post, this.poll]) {
      if (operation) this.abort(operation);
    }
    this.post = undefined;
    this.poll = undefined;
    this.scope = undefined;
    this.attempts.clear();
    this.views.clear();
  }

  open(scope: string) {
    if (this.scope && this.scope !== scope) this.leave(this.scope);
    this.scope = scope;
    this.notify();
  }

  leave(scope: string) {
    if (this.scope !== scope) return;
    this.scope = undefined;
    if (this.poll?.scope === scope) {
      this.abort(this.poll);
      this.poll = undefined;
      this.pauseStatus(
        scope,
        "Live status checks are paused. Check status to continue.",
      );
    }
  }

  refreshTime = () => {
    clearTimeout(this.clock);
    if (!this.enabled) return;
    const ms = this.blockedUntil - Date.now();
    if (ms > 0) this.clock = setTimeout(this.refreshTime, ms % 1000 || 1000);
    this.notify();
  };

  run(scope: string, request: RunExecutionRequest) {
    if (this.control(scope).disabled || !request.sourceCode.trim())
      return false;
    let key: string;
    try {
      key = this.newKey();
    } catch {
      this.update(scope, {
        feedback: {
          title: "Run unavailable",
          message: "This browser couldn’t create a secure request identifier.",
        },
      });
      return false;
    }
    const attempt = {
      key,
      request: Object.freeze({ ...request, stdin: request.stdin ?? "" }),
      startedAt: Date.now(),
    };
    this.submit(scope, attempt);
    return true;
  }

  retry(scope: string) {
    const attempt = this.attempts.get(scope);
    if (
      !this.enabled ||
      this.scope !== scope ||
      this.post ||
      this.poll ||
      !this.canReplay ||
      !attempt ||
      this.view(scope).feedback?.action !== "retry" ||
      this.blockedUntil > Date.now()
    )
      return;
    if (Date.now() - attempt.startedAt >= retryLifetimeMs) {
      this.reportAmbiguity(
        scope,
        attempt,
        "The safe retry window has expired.",
      );
      return;
    }
    this.submit(scope, attempt);
  }

  recheck(scope: string) {
    const execution = this.view(scope).execution;
    if (
      this.enabled &&
      this.scope === scope &&
      !this.post &&
      !this.poll &&
      execution &&
      outstanding(execution)
    ) {
      this.startPolling(scope, execution.executionId);
    }
  }

  dismiss(scope: string) {
    if (
      !this.enabled ||
      this.scope !== scope ||
      this.view(scope).phase !== "idle"
    )
      return;
    this.attempts.delete(scope);
    const execution = this.view(scope).execution;
    this.update(scope, {
      feedback: null,
      execution: outstanding(execution) ? null : execution,
    });
  }

  private submit(scope: string, attempt: Attempt) {
    this.attempts.set(scope, attempt);
    const operation = this.operation(scope, () => {
      this.post = undefined;
      this.reportAmbiguity(
        scope,
        attempt,
        "The Run Code request timed out before acceptance could be confirmed.",
      );
    });
    this.post = operation;
    this.update(scope, { phase: "submitting", feedback: null });
    void this.send(operation, attempt);
  }

  private async send(operation: Operation, attempt: Attempt) {
    const { scope, controller } = operation;
    try {
      const response = await this.transport.start(
        attempt.request,
        attempt.key,
        controller.signal,
      );
      if (this.post !== operation) return;
      if (!isStartResponse(response)) throw new Error("Invalid acceptance.");
      this.attempts.delete(scope);
      this.releasePost(operation);
      // Only confirmed acceptance creates local pacing. A replay keeps the
      // first submission timestamp and never starts a new five-second wait.
      this.setDeadline(
        Math.max(this.blockedUntil, attempt.startedAt + cooldownMs),
      );
      this.update(scope, {
        execution: { executionId: response.executionId, state: response.state },
        phase: "idle",
        feedback: null,
      });
      if (this.scope === scope)
        this.startPolling(scope, response.executionId, initialPollDelayMs);
      else
        this.pauseStatus(
          scope,
          "Run accepted. Check status to see its result.",
        );
    } catch (error) {
      if (this.post !== operation) return;
      this.releasePost(operation);
      this.handlePostError(scope, attempt, error);
    }
  }

  private handlePostError(scope: string, attempt: Attempt, error: unknown) {
    if (error instanceof ApiError && error.kind === "http") {
      if (error.status === 429) {
        const waitUntil = retryDeadline(error, Date.now());
        if (waitUntil !== null) this.setDeadline(waitUntil);
        this.attempts.delete(scope);
        this.update(scope, {
          phase: "idle",
          feedback: {
            title: "Run limit reached",
            message: rateLimitMessage(error),
          },
        });
        return;
      }
      if (
        error.status === 409 &&
        error.details?.code === "EXECUTION_IN_PROGRESS"
      ) {
        this.reportAmbiguity(
          scope,
          attempt,
          "The server is still processing the original request.",
        );
        return;
      }
      if (
        error.status === 409 &&
        error.details?.code === "EXECUTION_IDEMPOTENCY_CONFLICT"
      ) {
        // Keep this intent blocked until the user explicitly dismisses it.
        this.update(scope, {
          phase: "idle",
          feedback: {
            title: "Run request conflict",
            message:
              "This request key is already associated with different code, language, or input. Dismiss this request before starting another run.",
            dismissible: true,
          },
        });
        return;
      }
      if ([400, 401, 403, 404, 422].includes(error.status ?? 0)) {
        this.attempts.delete(scope);
        this.update(scope, {
          phase: "idle",
          feedback: {
            title: "Run rejected",
            message: error.message,
          },
        });
        return;
      }
    }
    if (error instanceof ApiError && error.kind === "configuration") {
      this.attempts.delete(scope);
      this.update(scope, {
        phase: "idle",
        feedback: {
          title: "Run unavailable",
          message: "The Run Code service is unavailable.",
        },
      });
      return;
    }
    this.reportAmbiguity(
      scope,
      attempt,
      error instanceof ApiError && error.status === 503
        ? "The Run Code service is temporarily unavailable. Acceptance could not be confirmed."
        : "Acceptance could not be confirmed. The original request may still run.",
    );
  }

  private reportAmbiguity(scope: string, attempt: Attempt, message: string) {
    const retry =
      this.canReplay && Date.now() - attempt.startedAt < retryLifetimeMs;
    this.update(scope, {
      phase: "idle",
      feedback: {
        title: "Run acceptance unknown",
        message: retry
          ? `${message} Retry sends the original code, language, and input with the same request key. Dismissing this request does not cancel it.`
          : `${message} A safe retry is unavailable. Dismissing this request does not cancel it.`,
        action: retry ? "retry" : undefined,
        dismissible: true,
      },
    });
  }

  private startPolling(scope: string, id: string, initialDelayMs = 0) {
    const operation = this.operation(scope, () => {
      this.poll = undefined;
      this.pauseStatus(
        scope,
        "No final result arrived within 60 seconds. The execution may still be running.",
      );
    });
    this.poll = operation;
    this.update(scope, { phase: "running", feedback: null });
    void this.pollStatus(operation, id, initialDelayMs);
  }

  private async pollStatus(
    operation: Operation,
    id: string,
    initialDelayMs: number,
  ) {
    const { scope, controller } = operation;
    // Avoid an immediate, usually empty status read after acceptance. Keep the
    // subsequent one-second cadence and make explicit rechecks immediate.
    if (initialDelayMs) await delay(controller.signal, initialDelayMs);
    let nextDelayMs = pollIntervalMs - initialDelayMs;
    while (this.poll === operation && Date.now() < operation.deadline) {
      try {
        const status = await this.transport.status(id, controller.signal);
        if (this.poll !== operation || Date.now() >= operation.deadline) break;
        if (!isStatusResponse(status) || status.executionId !== id) {
          this.endPoll(
            operation,
            "The status response could not be verified. Check status again.",
          );
          return;
        }
        this.update(scope, { execution: status, feedback: null });
        if (!outstanding(status)) {
          this.endPoll(operation);
          return;
        }
      } catch (error) {
        if (this.poll !== operation || Date.now() >= operation.deadline) break;
        if (!isTemporary(error)) {
          this.endPoll(
            operation,
            "The execution status is unavailable. Check status again.",
          );
          return;
        }
        if (!this.view(scope).feedback) {
          this.update(scope, {
            feedback: {
              title: "Status temporarily unavailable",
              message: "We’ll keep checking this execution for a result.",
            },
          });
        }
      }
      await delay(controller.signal, nextDelayMs);
      nextDelayMs = pollIntervalMs;
    }
    if (this.poll === operation)
      this.endPoll(
        operation,
        "No final result arrived within 60 seconds. The execution may still be running.",
      );
  }

  private endPoll(operation: Operation, message?: string) {
    this.abort(operation);
    this.poll = undefined;
    if (message) this.pauseStatus(operation.scope, message);
    else this.update(operation.scope, { phase: "idle" });
  }

  private pauseStatus(scope: string, message: string) {
    this.update(scope, {
      phase: "idle",
      feedback: {
        title: "Result pending",
        message: `${message} Stopping status checks does not cancel the execution.`,
        action: "recheck",
        dismissible: true,
      },
    });
  }

  private operation(scope: string, expired: () => void): Operation {
    const controller = new AbortController();
    return {
      scope,
      controller,
      deadline: Date.now() + waitMs,
      timer: setTimeout(() => {
        controller.abort();
        expired();
      }, waitMs),
    };
  }

  private releasePost(operation: Operation) {
    clearTimeout(operation.timer);
    this.post = undefined;
  }

  private abort(operation: Operation) {
    clearTimeout(operation.timer);
    operation.controller.abort();
  }

  private setDeadline(until: number) {
    this.blockedUntil = until;
    this.saveDeadline(until);
    this.refreshTime();
  }

  private update(scope: string, patch: Partial<RunView>) {
    this.views.set(scope, { ...this.view(scope), ...patch });
    this.notify();
  }

  private notify() {
    this.revision++;
    this.listeners.forEach((listener) => listener());
  }
}
