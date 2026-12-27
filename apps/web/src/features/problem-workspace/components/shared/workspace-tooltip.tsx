import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface WorkspaceTooltipProps {
  label: string;
  /** Optional keyboard shortcut shown beside the label, e.g. "Esc". */
  shortcut?: string;
  side?: "bottom" | "top";
  children: ReactNode;
}

/**
 * CSS-only tooltip: shows on hover and on keyboard focus. The trigger keeps its own aria-label,
 * so this is a visual aid and never the only accessible name.
 */
export function WorkspaceTooltip({
  label,
  shortcut,
  side = "bottom",
  children,
}: WorkspaceTooltipProps) {
  return (
    <span className="group/tip relative inline-flex">
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink opacity-0 shadow-sm",
          "transition-opacity delay-300 duration-150 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 motion-reduce:transition-none",
          side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5",
        )}
      >
        {label}
        {shortcut && (
          <kbd className="ml-2 rounded border border-line px-1 text-[11px] text-ink-2">
            {shortcut}
          </kbd>
        )}
      </span>
    </span>
  );
}
