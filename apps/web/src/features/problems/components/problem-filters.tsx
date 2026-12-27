"use client";

import { useState } from "react";
import { ChevronDown, Dices, SlidersHorizontal, X } from "lucide-react";

import { controlStyles } from "@/components/ui/control";
import { Drawer } from "@/components/ui/drawer";
import { Popover, type PopoverTriggerProps } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { DIFFICULTY_LABELS, STATUS_LABELS, topicLabel } from "../constants";
import type { ProblemsQuery } from "../types/problem.types";
import { AdvancedOptions, DifficultyOptions, StatusOptions, TopicOptions } from "./filter-controls";
import { ProblemSearch } from "./problem-search";

interface ProblemFiltersProps {
  query: ProblemsQuery;
  update: (patch: Partial<ProblemsQuery>) => void;
  resetFilters: () => void;
  activeCount: number;
  resultCount?: number;
  onRandomPick: () => void;
}

function FilterTrigger({ label, summary, active, ...props }: PopoverTriggerProps & { label: string; summary?: string; active?: boolean }) {
  return (
    <button type="button" {...props} className={controlStyles({ className: cn("gap-1.5", active && "bg-active") })}>
      {label}
      {summary && (
        <>
          <span aria-hidden="true" className="text-ink-2">
            ·
          </span>
          <span className="max-w-[9rem] truncate text-ink-2">{summary}</span>
        </>
      )}
      <ChevronDown className="h-3.5 w-3.5 text-ink-2" aria-hidden="true" />
    </button>
  );
}

function SheetSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-line px-2 py-3 last:border-b-0">
      <h3 className="px-2 pb-1.5 text-[13px] font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

export function ProblemFilters({ query, update, resetFilters, activeCount, resultCount, onRandomPick }: ProblemFiltersProps) {
  const [sheetOpen, setSheetOpen] = useState(false);

  const topicSummary =
    query.topics.length === 0 ? undefined : query.topics.length === 1 ? topicLabel(query.topics[0]) : `${query.topics.length} selected`;
  const advancedCount = (query.acceptMin !== null || query.acceptMax !== null ? 1 : 0) + (query.bookmarked ? 1 : 0);

  return (
    <>
      <div className="flex min-w-0 flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
        <ProblemSearch value={query.q} onChange={(q) => update({ q })} />

        {/* Desktop / tablet: compact popovers */}
        <div className="hidden flex-wrap items-center gap-2 md:flex">
          <Popover
            label="Difficulty filter"
            contentClassName="w-44"
            renderTrigger={(props) => (
              <FilterTrigger {...props} label="Difficulty" summary={query.difficulty ? DIFFICULTY_LABELS[query.difficulty] : undefined} active={!!query.difficulty} />
            )}
          >
            {({ close }) => (
              <DifficultyOptions
                value={query.difficulty}
                onChange={(difficulty) => {
                  update({ difficulty });
                  close();
                }}
              />
            )}
          </Popover>

          <Popover
            label="Topics filter"
            contentClassName="max-h-80 w-64 overflow-y-auto"
            renderTrigger={(props) => <FilterTrigger {...props} label="Topics" summary={topicSummary} active={query.topics.length > 0} />}
          >
            <TopicOptions value={query.topics} onChange={(topics) => update({ topics })} />
            <p className="px-2 pb-1 pt-2 text-xs text-ink-2">Shows problems with any selected topic.</p>
          </Popover>

          <Popover
            label="Status filter"
            contentClassName="w-44"
            renderTrigger={(props) => (
              <FilterTrigger {...props} label="Status" summary={query.status ? STATUS_LABELS[query.status] : undefined} active={!!query.status} />
            )}
          >
            {({ close }) => (
              <StatusOptions
                value={query.status}
                onChange={(status) => {
                  update({ status });
                  close();
                }}
              />
            )}
          </Popover>

          <Popover
            label="More filters"
            align="end"
            contentClassName="w-72 p-2"
            renderTrigger={(props) => (
              <FilterTrigger {...props} label="More filters" summary={advancedCount > 0 ? String(advancedCount) : undefined} active={advancedCount > 0} />
            )}
          >
            <AdvancedOptions query={query} update={update} />
          </Popover>

          <button
            type="button"
            onClick={onRandomPick}
            disabled={resultCount === undefined || resultCount === 0}
            className={controlStyles({ className: "gap-1.5" })}
          >
            <Dices className="h-4 w-4" aria-hidden="true" />
            Random pick
          </button>

          {activeCount > 0 && (
            <button type="button" onClick={resetFilters} className={controlStyles({ variant: "ghost" })}>
              Reset filters
            </button>
          )}
        </div>

        {/* Mobile: one button opening a bottom sheet */}
        <div className="flex w-full items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className={controlStyles({ className: "h-10 min-w-0 flex-1" })}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Filters
            {activeCount > 0 && <span className="rounded bg-ink px-1.5 text-[11px] tabular-nums text-canvas">{activeCount}</span>}
          </button>
          <button
            type="button"
            onClick={onRandomPick}
            disabled={resultCount === undefined || resultCount === 0}
            className={controlStyles({ className: "h-10 min-w-0 flex-1 gap-1.5" })}
          >
            <Dices className="h-4 w-4" aria-hidden="true" />
            Random
          </button>
        </div>
      </div>

      <Drawer open={sheetOpen} onClose={() => setSheetOpen(false)} side="bottom" label="Filters">
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold text-ink">Filters</h2>
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              aria-label="Close filters"
              className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-2 hover:bg-hover"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            <SheetSection title="Difficulty">
              <DifficultyOptions value={query.difficulty} onChange={(difficulty) => update({ difficulty })} />
            </SheetSection>
            <SheetSection title="Status">
              <StatusOptions value={query.status} onChange={(status) => update({ status })} />
            </SheetSection>
            <SheetSection title="Topics">
              <TopicOptions value={query.topics} onChange={(topics) => update({ topics })} />
            </SheetSection>
            <SheetSection title="More filters">
              <AdvancedOptions query={query} update={update} />
            </SheetSection>
          </div>
          <div className="flex gap-2 border-t border-line p-3">
            <button type="button" onClick={resetFilters} disabled={activeCount === 0} className={controlStyles({ className: "h-10" })}>
              Reset
            </button>
            <button type="button" onClick={() => setSheetOpen(false)} className={controlStyles({ variant: "solid", className: "h-10 flex-1" })}>
              {resultCount === undefined ? "Show problems" : `Show ${resultCount} problem${resultCount === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      </Drawer>
    </>
  );
}