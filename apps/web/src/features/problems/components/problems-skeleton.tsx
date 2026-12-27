const bar = "rounded bg-active motion-safe:animate-pulse";

/** Mirrors the real row layout so the page doesn't jump when data arrives. */
export function ProblemsSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading problems">
      <span className="sr-only">Loading problems…</span>
      <ul aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <li
            key={index}
            className="flex items-center gap-4 border-b border-line px-4 py-3.5 last:border-b-0"
          >
            <div className={`${bar} h-4 w-4 rounded-full`} />
            <div className="flex-1 space-y-2">
              <div
                className={`${bar} h-3.5`}
                style={{ width: `${38 + ((index * 13) % 32)}%` }}
              />
              <div className={`${bar} h-3 w-1/4`} />
            </div>
            <div className={`${bar} hidden h-3.5 w-12 md:block`} />
            <div className={`${bar} h-3.5 w-14`} />
          </li>
        ))}
      </ul>
    </div>
  );
}
