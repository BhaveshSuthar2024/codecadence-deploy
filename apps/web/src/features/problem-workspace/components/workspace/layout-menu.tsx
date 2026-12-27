"use client";

import { Check, LayoutPanelLeft, Maximize2, RotateCcw } from "lucide-react";

import { controlStyles } from "@/components/ui/control";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useWorkspaceLayoutStore } from "../../stores/workspace-layout.store";
import { WorkspaceTooltip } from "../shared/workspace-tooltip";

const itemClass =
  "focus-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-ink hover:bg-hover";

export function LayoutMenu() {
  const problemCollapsed = useWorkspaceLayoutStore((s) => s.problemCollapsed);
  const testcaseCollapsed = useWorkspaceLayoutStore((s) => s.testcaseCollapsed);
  const editorMaximized = useWorkspaceLayoutStore((s) => s.editorMaximized);
  const setProblemCollapsed = useWorkspaceLayoutStore(
    (s) => s.setProblemCollapsed,
  );
  const setTestcaseCollapsed = useWorkspaceLayoutStore(
    (s) => s.setTestcaseCollapsed,
  );
  const setEditorMaximized = useWorkspaceLayoutStore(
    (s) => s.setEditorMaximized,
  );
  const resetLayout = useWorkspaceLayoutStore((s) => s.resetLayout);

  return (
    <Popover
      label="Layout"
      role="menu"
      align="end"
      contentClassName="w-56"
      renderTrigger={(props) => (
        <WorkspaceTooltip label="Layout">
          <button
            type="button"
            {...props}
            aria-label="Layout"
            className={controlStyles({
              variant: "ghost",
              className: "h-8 w-8 px-0",
            })}
          >
            <LayoutPanelLeft className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </WorkspaceTooltip>
      )}
    >
      {({ close }) => (
        <>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={!problemCollapsed}
            className={itemClass}
            onClick={() => {
              setProblemCollapsed(!problemCollapsed);
              close();
            }}
          >
            <Check
              className={cn("h-4 w-4", problemCollapsed && "invisible")}
              aria-hidden="true"
            />
            Show description
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={!testcaseCollapsed}
            className={itemClass}
            onClick={() => {
              setTestcaseCollapsed(!testcaseCollapsed);
              close();
            }}
          >
            <Check
              className={cn("h-4 w-4", testcaseCollapsed && "invisible")}
              aria-hidden="true"
            />
            Show testcases
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={editorMaximized}
            className={itemClass}
            onClick={() => {
              setEditorMaximized(!editorMaximized);
              close();
            }}
          >
            <Maximize2 className="h-4 w-4 text-ink-2" aria-hidden="true" />
            {editorMaximized ? "Restore from maximized" : "Maximize editor"}
          </button>
          <div role="separator" className="my-1 h-px bg-line" />
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              resetLayout();
              close();
            }}
          >
            <RotateCcw className="h-4 w-4 text-ink-2" aria-hidden="true" />
            Reset layout
          </button>
        </>
      )}
    </Popover>
  );
}
