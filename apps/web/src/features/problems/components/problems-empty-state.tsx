import { Inbox, SearchX } from "lucide-react";

import { controlStyles } from "@/components/ui/control";

interface ProblemsEmptyStateProps {
  /** none: no problems exist · search: a search matched nothing · filters: filters matched nothing */
  kind: "none" | "search" | "filters";
  searchText?: string;
  onClearSearch?: () => void;
  onResetFilters?: () => void;
}

export function ProblemsEmptyState({ kind, searchText, onClearSearch, onResetFilters }: ProblemsEmptyStateProps) {
  const Icon = kind === "none" ? Inbox : SearchX;

  const copy = {
    none: { title: "No problems yet", body: "Problems will appear here as soon as they’re added." },
    search: {
      title: "No matching problems",
      body: `Nothing matches “${searchText}”. Check the spelling, or try a problem number or topic.`,
    },
    filters: { title: "No problems match these filters", body: "Try removing a filter or widening the acceptance range." },
  }[kind];

  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <Icon className="h-6 w-6 text-ink-2" aria-hidden="true" />
      <h3 className="mt-3 text-sm font-semibold text-ink">{copy.title}</h3>
      <p className="mt-1 max-w-sm text-[13px] text-ink-2">{copy.body}</p>
      <div className="mt-4 flex gap-2">
        {searchText && onClearSearch && (
          <button type="button" onClick={onClearSearch} className={controlStyles()}>
            Clear search
          </button>
        )}
        {kind !== "none" && onResetFilters && (
          <button type="button" onClick={onResetFilters} className={controlStyles({ variant: searchText ? "ghost" : "outline" })}>
            Reset filters
          </button>
        )}
      </div>
    </div>
  );
}