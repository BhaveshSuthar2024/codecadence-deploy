import { X } from "lucide-react";

import { DIFFICULTY_LABELS, STATUS_LABELS, topicLabel } from "../constants";
import type { ProblemsQuery } from "../types/problem.types";

interface ActiveFiltersProps {
  query: ProblemsQuery;
  update: (patch: Partial<ProblemsQuery>) => void;
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <li className="inline-flex h-6 items-center gap-0.5 rounded-md border border-line bg-surface pl-2 text-xs text-ink">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove filter: ${label}`}
        className="focus-ring inline-flex h-5 w-5 items-center justify-center rounded text-ink-2 hover:bg-hover hover:text-ink"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </li>
  );
}

function acceptanceLabel(min: number | null, max: number | null) {
  if (min !== null && max !== null) return `Acceptance ${min}–${max}%`;
  return min !== null ? `Acceptance ≥ ${min}%` : `Acceptance ≤ ${max}%`;
}

/** Every active filter, individually removable. Renders nothing when there are none. */
export function ActiveFilters({ query, update }: ActiveFiltersProps) {
  const hasRange = query.acceptMin !== null || query.acceptMax !== null;
  const any = query.difficulty || query.status || query.topics.length > 0 || hasRange || query.bookmarked;
  if (!any) return null;

  return (
    <ul aria-label="Active filters" className="mt-3 flex flex-wrap items-center gap-1.5">
      {query.difficulty && <Chip label={`Difficulty: ${DIFFICULTY_LABELS[query.difficulty]}`} onRemove={() => update({ difficulty: null })} />}
      {query.status && <Chip label={`Status: ${STATUS_LABELS[query.status]}`} onRemove={() => update({ status: null })} />}
      {query.topics.map((slug) => (
        <Chip key={slug} label={topicLabel(slug)} onRemove={() => update({ topics: query.topics.filter((topic) => topic !== slug) })} />
      ))}
      {hasRange && <Chip label={acceptanceLabel(query.acceptMin, query.acceptMax)} onRemove={() => update({ acceptMin: null, acceptMax: null })} />}
      {query.bookmarked && <Chip label="Bookmarked" onRemove={() => update({ bookmarked: false })} />}
    </ul>
  );
}