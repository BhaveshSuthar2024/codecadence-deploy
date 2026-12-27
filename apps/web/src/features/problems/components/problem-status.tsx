import { Check } from "lucide-react";

import type { ProblemStatus } from "../types/problem.types";
import { STATUS_LABELS } from "../constants";

/** Shape differs per status (check / half circle / empty circle) so it never relies on colour alone. */
export function ProblemStatusIcon({ status }: { status: ProblemStatus }) {
  return (
    <span className="inline-flex h-5 w-5 items-center justify-center" title={STATUS_LABELS[status]}>
      {status === "solved" && <Check className="h-[18px] w-[18px] text-easy" strokeWidth={2.5} aria-hidden="true" />}
      {status === "attempted" && (
        <svg viewBox="0 0 16 16" className="h-4 w-4 text-ink-2" aria-hidden="true">
          <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor" />
        </svg>
      )}
      {status === "todo" && (
        <svg viewBox="0 0 16 16" className="h-4 w-4 text-ink-3" aria-hidden="true">
          <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )}
      <span className="sr-only">{STATUS_LABELS[status]}</span>
    </span>
  );
}