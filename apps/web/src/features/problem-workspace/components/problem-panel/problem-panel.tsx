"use client";

import { useCallback, useState } from "react";
import {
  BookOpen,
  FileText,
  History,
  MessageSquareText,
  type LucideIcon,
} from "lucide-react";

import type { WorkspaceSubmission } from "../../hooks/use-submit-code";
import { SubmissionHistory } from "../submissions/submission-history";
import { SubmissionDetail } from "../submissions/submission-detail";
import { submissionLabel } from "../submissions/submission-presentation";
import { cn } from "@/lib/utils";
import { PanelFrame } from "../shared/panel-frame";
import type { WorkspaceProblem } from "../../types/workspace.types";
import { ProblemHeader } from "./problem-header";

type ProblemTab = "description" | "editorial" | "solutions" | "submissions";

const TABS: {
  id: ProblemTab;
  label: string;
  icon: LucideIcon;
}[] = [
  { id: "description", label: "Description", icon: FileText },
  { id: "editorial", label: "Editorial", icon: BookOpen },
  { id: "solutions", label: "Solutions", icon: MessageSquareText },
  { id: "submissions", label: "Submissions", icon: History },
];

export function ProblemPanel({
  problem,
  submission,
}: {
  problem: WorkspaceProblem;
  submission?: WorkspaceSubmission;
}) {
  const [activeTab, setActiveTab] = useState<ProblemTab>("description");
  const [inspection, setInspection] = useState<{
    userId: string;
    problemId: string;
    id: string;
    label: string;
  } | null>(null);
  const selected =
    inspection?.userId === submission?.userId &&
    inspection?.problemId === problem.databaseId
      ? inspection
      : null;
  const updateLabel = useCallback(
    (id: string, label: string) =>
      setInspection((current) =>
        current?.id === id && current.label !== label
          ? { ...current, label }
          : current,
      ),
    [],
  );

  return (
    <PanelFrame
      label="Problem description"
      header={
        <div
          role="tablist"
          aria-label="Problem resources"
          className="flex items-center gap-0.5 overflow-x-auto"
        >
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`problem-tab-${id}`}
              aria-selected={activeTab === id}
              aria-controls="problem-pane"
              onClick={() => setActiveTab(id)}
              className={cn(
                "focus-ring flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs transition-colors",
                activeTab === id
                  ? "bg-active font-medium text-ink"
                  : "text-ink-2 hover:bg-hover hover:text-ink",
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {id === "submissions" && selected ? selected.label : label}
            </button>
          ))}
        </div>
      }
      bodyClassName="min-h-0 overflow-auto"
    >
      <div
        role="tabpanel"
        id="problem-pane"
        aria-labelledby={`problem-tab-${activeTab}`}
        className="px-5 py-5 sm:px-6 sm:py-6"
      >
        {activeTab === "description" ? (
          <div className="space-y-8">
            <ProblemHeader problem={problem} />

            {problem.statement.length > 0 ? (
              <div className="space-y-5 text-sm leading-7 text-ink">
                {problem.statement.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-line bg-hover/45 p-4 text-sm leading-7 text-ink-2">
                The full statement for this problem has not been added to the
                catalog yet.
              </p>
            )}

            {problem.examples.length > 0 && (
              <section aria-labelledby="examples-heading" className="space-y-5">
                <div className="divide-y divide-line">
                  {problem.examples.map((example, index) => (
                    <article
                      key={`${example.input}-${index}`}
                      className="space-y-4 py-5 first:pt-0 last:pb-0"
                    >
                      <h3 className="text-[13px] font-semibold text-ink">
                        Example {index + 1}
                      </h3>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="min-w-0 space-y-1.5">
                          <p className="text-xs font-medium text-ink-2">
                            Input
                          </p>
                          <pre className="min-h-10 overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-line bg-hover/45 px-3 py-2 font-mono text-xs leading-relaxed text-ink">
                            {example.input}
                          </pre>
                        </div>
                        <div className="min-w-0 space-y-1.5">
                          <p className="text-xs font-medium text-ink-2">
                            Output
                          </p>
                          <pre className="min-h-10 overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-line bg-hover/45 px-3 py-2 font-mono text-xs leading-relaxed text-ink">
                            {example.output}
                          </pre>
                        </div>
                      </div>
                      {example.explanation && (
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-ink">
                            Explanation
                          </p>
                          <p className="text-[13px] leading-6 text-ink">
                            {example.explanation}
                          </p>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            )}

            {(problem.inputFormat || problem.outputFormat) && (
              <section className="space-y-5">
                {problem.inputFormat && (
                  <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-ink">
                      Input format
                    </h2>
                    <p className="whitespace-pre-wrap text-[13px] leading-6 text-ink">
                      {problem.inputFormat}
                    </p>
                  </div>
                )}
                {problem.outputFormat && (
                  <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-ink">
                      Output format
                    </h2>
                    <p className="whitespace-pre-wrap text-[13px] leading-6 text-ink">
                      {problem.outputFormat}
                    </p>
                  </div>
                )}
              </section>
            )}

            {problem.constraints.length > 0 && (
              <section
                aria-labelledby="constraints-heading"
                className="space-y-4"
              >
                <h2
                  id="constraints-heading"
                  className="text-sm font-semibold text-ink"
                >
                  Constraints
                </h2>
                <ul className="list-disc space-y-3 pl-5 font-mono text-xs leading-6 text-ink-2">
                  {problem.constraints.map((constraint) => (
                    <li key={constraint}>{constraint}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : activeTab === "submissions" &&
          problem.databaseId &&
          submission?.userId ? (
          selected ? (
            <SubmissionDetail
              key={`${selected.userId}:${selected.id}`}
              userId={selected.userId}
              id={selected.id}
              problemId={problem.databaseId}
              context="embedded"
              onBack={() => setInspection(null)}
              onClose={() => setInspection(null)}
              onStatus={updateLabel}
            />
          ) : (
            <SubmissionHistory
              userId={submission.userId}
              problemId={problem.databaseId}
              onInspect={(id, item) =>
                setInspection({
                  userId: submission.userId!,
                  problemId: problem.databaseId!,
                  id,
                  label: item ? submissionLabel(item) : "Submission detail",
                })
              }
            />
          )
        ) : (
          <div className="flex min-h-48 flex-col items-center justify-center px-4 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-hover text-ink-2">
              {activeTab === "editorial" ? (
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              ) : activeTab === "solutions" ? (
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
              ) : (
                <History className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <p className="mt-3 text-sm font-medium text-ink">
              {activeTab === "editorial"
                ? "Editorial coming soon"
                : activeTab === "solutions"
                  ? "No community solutions yet"
                  : "No submissions yet"}
            </p>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-ink-2">
              {activeTab === "submissions"
                ? "Your attempts will appear here when submissions are available."
                : "Problem resources are not available for this challenge yet."}
            </p>
          </div>
        )}
      </div>
    </PanelFrame>
  );
}
