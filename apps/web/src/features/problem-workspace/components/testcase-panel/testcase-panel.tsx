"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Clipboard,
  Copy,
  FlaskConical,
  Terminal,
  Trash2,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuth } from "@/features/auth/hooks/use-auth";
import type { WorkspaceSubmission } from "../../hooks/use-submit-code";
import { SubmissionResultPanel } from "../submissions/submission-result";
import type { WorkspaceRun } from "../../hooks/use-run-code";
import { PanelFrame } from "../shared/panel-frame";
import type {
  ExecutionNotice,
  ProblemExample,
} from "../../types/workspace.types";

type Tab = "testcase" | "custom-input" | "result" | "submission";

const tabs: { id: Tab; label: string; icon: typeof Terminal }[] = [
  { id: "testcase", label: "Testcase", icon: FlaskConical },
  { id: "custom-input", label: "Custom Input", icon: Clipboard },
  { id: "result", label: "Test Result", icon: Terminal },
];

interface TestcasePanelProps {
  problemId: number;
  examples: ProblemExample[];
  executionNotice: ExecutionNotice | null;
  run: WorkspaceRun;
  submission?: WorkspaceSubmission;
  onCustomInputChange: (input: string) => void;
}

export function TestcasePanel({
  problemId,
  examples,
  executionNotice,
  run,
  submission,
  onCustomInputChange,
}: TestcasePanelProps) {
  const { user, isLoading, isError } = useAuth();

  if (isLoading) {
    return <TestcasePanelMessage message="Restoring your account…" />;
  }
  if (isError || !user) {
    return <TestcasePanelMessage message="Your session is unavailable." />;
  }

  return (
    <TestcasePanelContent
      key={`${user.id}:${problemId}`}
      problemId={problemId}
      userId={user.id}
      examples={examples}
      executionNotice={executionNotice}
      run={run}
      submission={submission}
      onCustomInputChange={onCustomInputChange}
    />
  );
}

function TestcasePanelMessage({ message }: { message: string }) {
  return (
    <PanelFrame
      label="Testcases and results"
      header={
        <h2 className="px-1.5 text-[13px] font-medium text-ink">Testcases</h2>
      }
    >
      <div className="p-3 text-sm text-ink-2">{message}</div>
    </PanelFrame>
  );
}

function TestcasePanelContent({
  problemId,
  userId,
  examples,
  executionNotice,
  run,
  submission,
  onCustomInputChange,
}: TestcasePanelProps & { userId: string }) {
  const { execution, feedback, phase } = run.view;
  const actionNotice = executionNotice
    ? {
        title:
          executionNotice.action === "run"
            ? "Run unavailable"
            : "Submission unavailable",
        message: executionNotice.message,
      }
    : null;
  const [active, setActive] = useState<Tab>("testcase");
  const activityKey = submission?.activityKey;
  useEffect(() => {
    if (activityKey) setActive("submission");
  }, [activityKey]);
  const [selectedCase, setSelectedCase] = useState(0);
  const [customInput, setCustomInput] = useState("");
  const [inputRestored, setInputRestored] = useState(false);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [inputStatus, setInputStatus] = useState("Restoring custom input…");
  const [copyStatus, setCopyStatus] = useState("");
  const customInputKey = `codecadence:custom-input:${userId}:${problemId}`;
  const pendingInputRef = useRef<{
    key: string;
    value: string;
    canPersist: boolean;
  } | null>(null);

  useEffect(() => {
    if (executionNotice || feedback || execution || phase !== "idle") {
      setActive("result");
    }
  }, [execution, feedback, executionNotice, phase]);

  useEffect(() => {
    try {
      const restoredInput = localStorage.getItem(customInputKey) ?? "";
      setCustomInput(restoredInput);
      onCustomInputChange(restoredInput);
      setStorageUnavailable(false);
      setInputStatus("Custom input restored");
    } catch {
      onCustomInputChange("");
      setStorageUnavailable(true);
      setInputStatus("Local storage unavailable");
    } finally {
      setInputRestored(true);
    }
  }, [customInputKey, onCustomInputChange]);

  useEffect(() => {
    if (!inputRestored || storageUnavailable) return;
    const timeout = window.setTimeout(() => {
      try {
        localStorage.setItem(customInputKey, customInput);
        setInputStatus("Custom input saved locally");
      } catch {
        setStorageUnavailable(true);
        setInputStatus("Local storage unavailable");
      }
    }, 500);
    return () => window.clearTimeout(timeout);
  }, [customInput, customInputKey, inputRestored, storageUnavailable]);

  useEffect(() => {
    pendingInputRef.current = {
      key: customInputKey,
      value: customInput,
      canPersist: inputRestored && !storageUnavailable,
    };
  }, [customInput, customInputKey, inputRestored, storageUnavailable]);

  useEffect(
    () => () => {
      const pendingInput = pendingInputRef.current;
      if (!pendingInput?.canPersist) return;
      try {
        localStorage.setItem(pendingInput.key, pendingInput.value);
      } catch (error) {
        console.error("Could not save the final custom input.", error);
      }
    },
    [],
  );

  function updateCustomInput(nextInput: string) {
    setCustomInput(nextInput);
    onCustomInputChange(nextInput);
  }

  const example = examples[selectedCase] ?? examples[0];

  return (
    <PanelFrame
      label="Testcases and results"
      header={
        <div
          role="tablist"
          aria-label="Testcases and results"
          className="flex items-center gap-0.5 overflow-x-auto"
        >
          {(submission
            ? [
                ...tabs,
                {
                  id: "submission" as const,
                  label: "Submission",
                  icon: Terminal,
                },
              ]
            : tabs
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`testcase-tab-${id}`}
              aria-selected={active === id}
              aria-controls="testcase-pane"
              onClick={() => setActive(id)}
              className={cn(
                "focus-ring flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[13px] transition-colors",
                active === id
                  ? "bg-active font-medium text-ink"
                  : "text-ink-2 hover:bg-hover hover:text-ink",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      }
      bodyClassName="min-h-0 overflow-auto"
    >
      <div
        role="tabpanel"
        id="testcase-pane"
        aria-labelledby={`testcase-tab-${active}`}
        className="h-full min-h-0 p-3"
      >
        {active === "submission" && submission && (
          <SubmissionResultPanel submission={submission} />
        )}
        {active === "testcase" &&
          (example ? (
            <div className="space-y-3">
              <div
                role="group"
                aria-label="Sample test cases"
                className="flex items-center gap-1"
              >
                {examples.map((_, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-pressed={selectedCase === index}
                    onClick={() => setSelectedCase(index)}
                    className={cn(
                      "focus-ring h-7 rounded-md px-2.5 text-xs transition-colors",
                      selectedCase === index
                        ? "bg-active font-medium text-ink"
                        : "text-ink-2 hover:bg-hover hover:text-ink",
                    )}
                  >
                    Case {index + 1}
                  </button>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-xs font-medium text-ink-2">Input</p>
                  <pre className="min-h-12 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-hover/60 px-3 py-2 font-mono text-xs leading-relaxed text-ink">
                    {example.input}
                  </pre>
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-ink-2">
                    Expected output
                  </p>
                  <pre className="min-h-12 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-hover/60 px-3 py-2 font-mono text-xs leading-relaxed text-ink">
                    {example.output}
                  </pre>
                </div>
              </div>
              {example.explanation && (
                <p className="text-xs leading-relaxed text-ink-2">
                  <span className="font-medium text-ink">Explanation: </span>
                  {example.explanation}
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink-2">
              Sample cases are not available for this challenge yet.
            </p>
          ))}
        {active === "custom-input" && (
          <div className="flex h-full min-h-0 flex-col gap-2">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <p className="text-xs text-ink-2" aria-live="polite">
                {storageUnavailable ? "Local storage unavailable" : inputStatus}
              </p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(customInput);
                      setCopyStatus("Input copied");
                    } catch {
                      setCopyStatus("Couldn’t copy input");
                    }
                  }}
                  className="focus-ring inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-ink-2 hover:bg-hover hover:text-ink"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => updateCustomInput("")}
                  disabled={!customInput}
                  className="focus-ring inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-ink-2 hover:bg-hover hover:text-ink disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              </div>
            </div>
            <label className="sr-only" htmlFor={`custom-input-${problemId}`}>
              Custom input
            </label>
            <textarea
              id={`custom-input-${problemId}`}
              value={customInput}
              onChange={(event) => {
                updateCustomInput(event.target.value);
                setInputStatus("Unsaved changes");
                setCopyStatus("");
              }}
              placeholder="Enter custom input here…"
              spellCheck={false}
              className="focus-ring min-h-0 min-w-0 flex-1 resize-y rounded-md border border-line bg-hover/45 px-3 py-2 font-mono text-xs leading-relaxed text-ink outline-none placeholder:text-ink-3"
            />
            <p role="status" className="min-h-4 text-xs text-ink-3">
              {copyStatus}
            </p>
          </div>
        )}
        {active === "result" && (
          <div className="space-y-3">
            {[actionNotice, feedback].map(
              (notice, index) =>
                notice && (
                  <div
                    key={index}
                    role="status"
                    className="flex max-w-2xl items-start gap-3 rounded-lg border border-line bg-hover/60 p-4"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-medium"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-sm font-medium text-ink">
                        {notice.title}
                      </p>
                      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
                        {notice.message}
                      </p>
                      {notice === feedback && feedback && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {feedback.action && (
                            <button
                              type="button"
                              onClick={
                                feedback.action === "retry"
                                  ? run.retry
                                  : run.recheck
                              }
                              disabled={
                                run.control.phase !== "idle" ||
                                (feedback.action === "retry" &&
                                  run.control.remainingSeconds > 0)
                              }
                              className="focus-ring rounded-md border border-line px-2 py-1 text-xs text-ink hover:bg-hover disabled:opacity-50"
                            >
                              {feedback.action === "retry"
                                ? "Retry original run"
                                : "Check status"}
                            </button>
                          )}
                          {feedback.dismissible && (
                            <button
                              type="button"
                              onClick={run.dismiss}
                              className="focus-ring rounded-md px-2 py-1 text-xs text-ink-2 hover:bg-hover"
                            >
                              {feedback.action === "recheck"
                                ? "Stop tracking"
                                : "Dismiss request"}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ),
            )}
            {phase !== "idle" && (
              <div
                role="status"
                aria-live="polite"
                className="flex h-full min-h-20 items-center justify-center"
              >
                <p className="text-center text-[13px] text-ink-2">
                  {phase === "submitting"
                    ? "Submitting your code…"
                    : execution?.state === "QUEUED"
                      ? "Execution queued…"
                      : execution?.state === "RUNNING"
                        ? "Running your code…"
                        : "Checking your execution…"}
                </p>
              </div>
            )}
            {execution?.state === "FAILED" ? (
              <div
                role="alert"
                className="flex max-w-2xl items-start gap-3 rounded-lg border border-line bg-hover/60 p-4"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-medium"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-medium text-ink">
                    Execution failed
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
                    {execution.error?.message ??
                      "The execution could not be completed. Please try again."}
                  </p>
                </div>
              </div>
            ) : execution?.state === "COMPLETED" && execution.result ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-line bg-hover/60 p-3">
                  <p className="text-sm font-medium text-ink">
                    Execution finished
                  </p>
                  <p className="mt-1 text-[13px] text-ink-2">
                    Status: {execution.result.status.replaceAll("_", " ")}
                  </p>
                  {(execution.result.executionTimeMs !== null ||
                    execution.result.memoryKb !== null) && (
                    <p className="mt-1 text-[11px] text-ink-3">
                      {[
                        execution.result.executionTimeMs === null
                          ? null
                          : `${execution.result.executionTimeMs} ms`,
                        execution.result.memoryKb === null
                          ? null
                          : `${execution.result.memoryKb} KB`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-ink-2">
                      Standard output
                    </p>
                    <pre className="min-h-20 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-hover/60 px-3 py-2 font-mono text-xs leading-relaxed text-ink">
                      {execution.result.stdout || "(no output)"}
                    </pre>
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-ink-2">
                      Standard error
                    </p>
                    <pre className="min-h-20 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-hover/60 px-3 py-2 font-mono text-xs leading-relaxed text-ink">
                      {execution.result.stderr || "(no output)"}
                    </pre>
                  </div>
                </div>
                {execution.result.compilationOutput && (
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-ink-2">
                      Compilation output
                    </p>
                    <pre className="overflow-auto whitespace-pre-wrap rounded-md border border-line bg-hover/60 px-3 py-2 font-mono text-xs leading-relaxed text-ink">
                      {execution.result.compilationOutput}
                    </pre>
                  </div>
                )}
              </div>
            ) : !actionNotice && !feedback && phase === "idle" ? (
              <div className="flex h-full min-h-20 items-center justify-center">
                <p className="text-center text-[13px] text-ink-2">
                  Run your code to see the result here.
                </p>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </PanelFrame>
  );
}
