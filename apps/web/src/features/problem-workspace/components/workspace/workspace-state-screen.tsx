import type { ReactNode } from "react";

import { WorkspaceHeader } from "./workspace-header";

/** Full-screen message for "problem not found" and "couldn't load" (generic, never shows server details). */
export function WorkspaceStateScreen({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <WorkspaceHeader showLayoutControls={false} />
      <div
        role="alert"
        className="flex flex-1 flex-col items-center justify-center px-6 text-center"
      >
        <h1 className="text-lg font-semibold text-ink">{title}</h1>
        <p className="mt-1 max-w-sm text-[13px] text-ink-2">{description}</p>
        <div className="mt-4 flex gap-2">{children}</div>
      </div>
    </div>
  );
}
