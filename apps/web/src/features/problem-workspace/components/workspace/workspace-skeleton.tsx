import { WorkspaceHeader } from "./workspace-header";

const bar = "rounded bg-active motion-safe:animate-pulse";

/** Shown while the problem loads and until the browser can pick the desktop or mobile layout. */
export function WorkspaceSkeleton() {
  return (
    <div role="status" aria-label="Loading workspace" className="problem-workspace flex h-dvh flex-col bg-canvas">
      <span className="sr-only">Loading workspace…</span>
      <WorkspaceHeader showLayoutControls={false} />
      <div aria-hidden="true" className="flex min-h-0 flex-1 gap-2 p-2">
        <div className="hidden w-[40%] space-y-3 rounded-lg border border-line bg-surface p-5 md:block">
          <div className={`${bar} h-5 w-2/3`} />
          <div className={`${bar} h-3 w-1/3`} />
          <div className="space-y-2 pt-4">
            {[92, 100, 85, 96, 60].map((width, i) => (
              <div key={i} className={`${bar} h-3`} style={{ width: `${width}%` }} />
            ))}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="min-h-0 flex-[65] rounded-lg border border-line bg-surface" />
          <div className="hidden min-h-0 flex-[35] rounded-lg border border-line bg-surface md:block" />
        </div>
      </div>
    </div>
  );
}