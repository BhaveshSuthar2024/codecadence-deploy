"use client";

import { useEffect, type KeyboardEvent, type ReactNode } from "react";
import { Code2, FileText, FlaskConical, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import type { WorkspaceSubmission } from "../../hooks/use-submit-code";
import type { WorkspaceRun } from "../../hooks/use-run-code";
import { useWorkspaceLayoutStore } from "../../stores/workspace-layout.store";
import type {
  ExecutionNotice,
  MobileTab,
  WorkspaceProblem,
} from "../../types/workspace.types";
import { EditorPanel } from "../editor-panel/editor-panel";
import { ProblemPanel } from "../problem-panel/problem-panel";
import { TestcasePanel } from "../testcase-panel/testcase-panel";

const TABS: { id: MobileTab; label: string; icon: LucideIcon }[] = [
  { id: "description", label: "Description", icon: FileText },
  { id: "code", label: "Code", icon: Code2 },
  { id: "testcases", label: "Testcases", icon: FlaskConical },
];

/**
 * Below tablet width the three panels become tabs. Every pane stays mounted and is only hidden,
 * so editor and testcase state survive tab switches.
 */
interface MobileWorkspaceProps {
  problem: WorkspaceProblem;
  executionNotice: ExecutionNotice | null;
  run: WorkspaceRun;
  onCustomInputChange: (input: string) => void;
  onRun: (languageId: number, code: string) => void;
  onSubmit: (languageId: number, code: string) => void;
  submission?: WorkspaceSubmission;
}

export function MobileWorkspace({
  problem,
  executionNotice,
  run,
  onCustomInputChange,
  onRun,
  onSubmit,
  submission,
}: MobileWorkspaceProps) {
  const tab = useWorkspaceLayoutStore((state) => state.mobileTab);
  const setTab = useWorkspaceLayoutStore((state) => state.setMobileTab);

  const { phase, feedback, execution } = run.view;
  const executionId = execution?.executionId;
  useEffect(() => {
    if (phase !== "idle" || feedback || executionId) setTab("testcases");
  }, [phase, feedback, executionId, setTab]);

  const activityKey = submission?.activityKey;
  useEffect(() => {
    if (activityKey) setTab("testcases");
  }, [activityKey, setTab]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = TABS.findIndex((item) => item.id === tab);
    const next =
      event.key === "ArrowRight"
        ? index + 1
        : event.key === "ArrowLeft"
          ? index - 1
          : null;
    if (next === null) return;
    event.preventDefault();
    const target = TABS[(next + TABS.length) % TABS.length];
    setTab(target.id);
    document.getElementById(`workspace-tab-${target.id}`)?.focus();
  }

  const pane = (id: MobileTab, content: ReactNode) => (
    <div
      role="tabpanel"
      id={`workspace-pane-${id}`}
      aria-labelledby={`workspace-tab-${id}`}
      hidden={tab !== id}
      className="h-full min-h-0 p-2"
    >
      {content}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        {pane(
          "description",
          <ProblemPanel problem={problem} submission={submission} />,
        )}
        {pane(
          "code",
          <EditorPanel
            problem={problem}
            onRun={onRun}
            onSubmit={onSubmit}
            runControl={run.control}
            submissionDisabled={submission?.disabled}
          />,
        )}
        {pane(
          "testcases",
          <TestcasePanel
            problemId={problem.id}
            examples={problem.examples}
            submission={submission}
            executionNotice={executionNotice}
            run={run}
            onCustomInputChange={onCustomInputChange}
          />,
        )}
      </div>

      <div
        role="tablist"
        aria-label="Workspace sections"
        onKeyDown={onKeyDown}
        className="grid shrink-0 grid-cols-3 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`workspace-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`workspace-pane-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            className={cn(
              "focus-ring flex h-14 flex-col items-center justify-center gap-1 text-xs transition-colors",
              tab === id ? "font-medium text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            <Icon
              className={cn("h-5 w-5", tab === id && "text-accent")}
              aria-hidden="true"
            />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
