import Link from "next/link";

import { controlStyles } from "@/components/ui/control";

/**
 * Daily practice entry point for browsing unsolved problems.
 */
export function DailyPracticeSection() {
  return (
    <section
      aria-labelledby="daily-practice-heading"
      className="mt-5 flex flex-col gap-3 rounded-lg border border-line bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div>
        <h2 id="daily-practice-heading" className="text-sm font-semibold text-ink">
          Daily practice
        </h2>
        <p className="mt-0.5 text-[13px] text-ink-2">Make a little progress today. Pick a problem and keep your practice going.</p>
      </div>
      <Link href="/problems?status=todo" className={controlStyles({ className: "shrink-0 self-start sm:self-auto" })}>
        Problem of the day
      </Link>
    </section>
  );
}