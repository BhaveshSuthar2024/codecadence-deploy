"use client";

import { useEffect } from "react";
import { ChevronUp, Maximize2, Minimize2, PanelLeftOpen } from "lucide-react";
import { Group, Panel } from "react-resizable-panels";

import { useWorkspaceLayout } from "../../hooks/use-workspace-layout";
import type { WorkspaceSubmission } from "../../hooks/use-submit-code";
import type { WorkspaceRun } from "../../hooks/use-run-code";
import { PANEL_IDS, PANEL_LIMITS } from "../../lib/workspace-config";
import type {
  ExecutionNotice,
  WorkspaceProblem,
} from "../../types/workspace.types";
import { EditorPanel } from "../editor-panel/editor-panel";
import { ProblemPanel } from "../problem-panel/problem-panel";
import { WorkspaceIconButton } from "../shared/workspace-icon-button";
import { TestcasePanel } from "../testcase-panel/testcase-panel";
import { ResizeHandle } from "./resize-handle";

/** Desktop and tablet: three independently resizable, collapsible panels. */
interface WorkspaceLayoutProps {
  problem: WorkspaceProblem;
  executionNotice: ExecutionNotice | null;
  run: WorkspaceRun;
  onCustomInputChange: (input: string) => void;
  onRun: (languageId: number, code: string) => void;
  onSubmit: (languageId: number, code: string) => void;
  submission?: WorkspaceSubmission;
}

export function WorkspaceLayout({
  problem,
  executionNotice,
  run,
  onCustomInputChange,
  onRun,
  onSubmit,
  submission,
}: WorkspaceLayoutProps) {
  const layout = useWorkspaceLayout();
  const { problemCollapsed, testcaseCollapsed, editorMaximized } = layout;

  const activityKey = submission?.activityKey;
  useEffect(() => {
    if (activityKey) {
      layout.setEditorMaximized(false);
      layout.setTestcaseCollapsed(false);
    }
  }, [activityKey]);

  return (
    <div className="flex h-full min-h-0 p-2">
      {problemCollapsed && !editorMaximized && (
        <div className="mr-2 flex w-9 shrink-0 flex-col items-center rounded-lg border border-line bg-surface py-1.5">
          <WorkspaceIconButton
            icon={PanelLeftOpen}
            label="Show description"
            onClick={() => layout.setProblemCollapsed(false)}
          />
        </div>
      )}

      <Group
        orientation="horizontal"
        defaultLayout={layout.initialHorizontal}
        groupRef={layout.refs.horizontalRef}
        onLayoutChanged={layout.onHorizontalChanged}
        className="min-h-0 min-w-0 flex-1"
      >
        <Panel
          id={PANEL_IDS.problem}
          panelRef={layout.refs.problemRef}
          minSize={PANEL_LIMITS.problem.min}
          maxSize={PANEL_LIMITS.problem.max}
          collapsible
          collapsedSize="0%"
        >
          <ProblemPanel problem={problem} submission={submission} />
        </Panel>

        <ResizeHandle axis="x" label="Resize description panel" />

        <Panel id={PANEL_IDS.workspace} minSize={PANEL_LIMITS.workspace.min}>
          <div className="flex h-full min-h-0 flex-col">
            <Group
              orientation="vertical"
              defaultLayout={layout.initialVertical}
              groupRef={layout.refs.verticalRef}
              onLayoutChanged={layout.onVerticalChanged}
              className="min-h-0 flex-1"
            >
              <Panel id={PANEL_IDS.editor} minSize={PANEL_LIMITS.editor.min}>
                <EditorPanel
                  problem={problem}
                  onRun={onRun}
                  onSubmit={onSubmit}
                  runControl={run.control}
                  submissionDisabled={submission?.disabled}
                  actions={
                    <WorkspaceIconButton
                      icon={editorMaximized ? Minimize2 : Maximize2}
                      label={
                        editorMaximized ? "Restore layout" : "Maximize editor"
                      }
                      shortcut={editorMaximized ? "Esc" : undefined}
                      pressed={editorMaximized}
                      onClick={() =>
                        layout.setEditorMaximized(!editorMaximized)
                      }
                    />
                  }
                />
              </Panel>

              <ResizeHandle axis="y" label="Resize testcases panel" />

              <Panel
                id={PANEL_IDS.testcases}
                panelRef={layout.refs.testcasesRef}
                minSize={PANEL_LIMITS.testcases.min}
                maxSize={PANEL_LIMITS.testcases.max}
                collapsible
                collapsedSize="0%"
              >
                <TestcasePanel
                  problemId={problem.id}
                  examples={problem.examples}
                  submission={submission}
                  executionNotice={executionNotice}
                  run={run}
                  onCustomInputChange={onCustomInputChange}
                />
              </Panel>
            </Group>

            {testcaseCollapsed && !editorMaximized && (
              <button
                type="button"
                onClick={() => layout.setTestcaseCollapsed(false)}
                aria-label="Show testcases"
                className="focus-ring mt-2 flex h-9 w-full shrink-0 items-center justify-between rounded-lg border border-line bg-surface px-3 text-[13px] text-ink-2 transition-colors hover:bg-hover hover:text-ink"
              >
                Testcases
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </Panel>
      </Group>
    </div>
  );
}
