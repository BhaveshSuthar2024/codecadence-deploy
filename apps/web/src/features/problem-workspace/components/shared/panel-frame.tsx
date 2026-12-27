import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface PanelFrameProps {
  label: string;
  /** Left side of the header: tabs or a title. */
  header: ReactNode;
  /** Right side of the header: panel actions. */
  actions?: ReactNode;
  actionsClassName?: string;
  children: ReactNode;
  bodyClassName?: string;
}

/** The island every workspace panel sits in: fixed header, independently scrolling body. */
export function PanelFrame({
  label,
  header,
  actions,
  actionsClassName,
  children,
  bodyClassName,
}: PanelFrameProps) {
  return (
    <section
      aria-label={label}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-surface"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line bg-hover/60 px-2">
        <div className="flex min-w-0 items-center gap-1">{header}</div>
        {actions && (
          <div
            className={cn(
              "flex shrink-0 items-center gap-0.5",
              actionsClassName,
            )}
          >
            {actions}
          </div>
        )}
      </div>
      <div className={cn("min-h-0 flex-1 overflow-auto", bodyClassName)}>
        {children}
      </div>
    </section>
  );
}

/** A header tab label (single active tab for now; real tabs arrive with their content). */
export function PanelTitle({
  icon,
  children,
}: {
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <h2 className="flex items-center gap-1.5 px-1.5 text-[13px] font-medium text-ink">
      <span className="text-ink-2" aria-hidden="true">
        {icon}
      </span>
      {children}
    </h2>
  );
}
