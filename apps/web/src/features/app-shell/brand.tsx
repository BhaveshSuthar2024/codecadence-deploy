import Link from "next/link";

import { cn } from "@/lib/utils";

/** Original mark: three ascending bars (small steps, repeated). Colours follow the active theme. */
export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link
      href="/problems"
      aria-label="CodeCadence"
      className="focus-ring inline-flex items-center gap-2 rounded-md text-[15px] tracking-tight text-ink"
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="14" width="5" height="8" rx="1.5" className="fill-ink" />
        <rect
          x="9.5"
          y="9"
          width="5"
          height="13"
          rx="1.5"
          className="fill-ink"
        />
        <rect
          x="17"
          y="3"
          width="5"
          height="19"
          rx="1.5"
          className="fill-accent"
        />
      </svg>
      <span data-sidebar-brand-name className={cn(collapsed && "sr-only")}>
        <span className="font-semibold">Code</span>
        <span className="font-normal">Cadence</span>
      </span>
    </Link>
  );
}
