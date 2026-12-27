"use client";

import { useState } from "react";

import { DIFFICULTIES, DIFFICULTY_LABELS, FILTER_TOPICS, STATUSES, STATUS_LABELS } from "../constants";
import type { Difficulty, ProblemStatus, ProblemsQuery } from "../types/problem.types";
import { FilterOption } from "./filter-option";

// These option lists are shared by the desktop popovers and the mobile bottom sheet.

export function DifficultyOptions({ value, onChange }: { value: Difficulty | null; onChange: (value: Difficulty | null) => void }) {
  return (
    <div role="radiogroup" aria-label="Difficulty">
      <FilterOption type="radio" label="All" checked={value === null} onSelect={() => onChange(null)} />
      {DIFFICULTIES.map((difficulty) => (
        <FilterOption
          key={difficulty}
          type="radio"
          label={DIFFICULTY_LABELS[difficulty]}
          checked={value === difficulty}
          onSelect={() => onChange(difficulty)}
        />
      ))}
    </div>
  );
}

export function StatusOptions({ value, onChange }: { value: ProblemStatus | null; onChange: (value: ProblemStatus | null) => void }) {
  return (
    <div role="radiogroup" aria-label="Status">
      <FilterOption type="radio" label="All" checked={value === null} onSelect={() => onChange(null)} />
      {STATUSES.map((status) => (
        <FilterOption key={status} type="radio" label={STATUS_LABELS[status]} checked={value === status} onSelect={() => onChange(status)} />
      ))}
    </div>
  );
}

export function TopicOptions({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  return (
    <div>
      {value.length > 0 && (
        <div className="flex items-center justify-between px-2 pb-1">
          <span className="text-xs text-ink-2">{value.length} selected</span>
          <button
            type="button"
            onClick={() => onChange([])}
            className="focus-ring rounded px-1.5 py-1 text-xs font-medium text-ink-2 hover:bg-hover hover:text-ink"
          >
            Clear all
          </button>
        </div>
      )}
      <div role="group" aria-label="Topics">
        {FILTER_TOPICS.map((topic) => (
          <FilterOption
            key={topic.slug}
            type="checkbox"
            label={topic.label}
            checked={value.includes(topic.slug)}
            onSelect={() => onChange(value.includes(topic.slug) ? value.filter((slug) => slug !== topic.slug) : [...value, topic.slug])}
          />
        ))}
      </div>
    </div>
  );
}

const clampPercent = (value: number) => Math.min(100, Math.max(0, value));

function AcceptanceRange({ min, max, onCommit }: { min: number | null; max: number | null; onCommit: (min: number | null, max: number | null) => void }) {
  const [low, setLow] = useState(min === null ? "" : String(min));
  const [high, setHigh] = useState(max === null ? "" : String(max));

  function commit() {
    let a = low.trim() === "" || Number.isNaN(Number(low)) ? null : clampPercent(Number(low));
    let b = high.trim() === "" || Number.isNaN(Number(high)) ? null : clampPercent(Number(high));
    if (a !== null && b !== null && a > b) [a, b] = [b, a];
    onCommit(a, b);
  }

  const inputClass =
    "focus-ring h-8 w-full rounded-md border border-line bg-surface px-2 text-[13px] tabular-nums text-ink placeholder:text-ink-3";

  return (
    <fieldset>
      <legend className="px-2 pb-1.5 text-[13px] font-medium text-ink">Acceptance rate (%)</legend>
      <div className="flex items-center gap-2 px-2">
        <label className="flex-1">
          <span className="sr-only">Minimum acceptance rate</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            placeholder="Min"
            value={low}
            onChange={(event) => setLow(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => event.key === "Enter" && commit()}
            className={inputClass}
          />
        </label>
        <span aria-hidden="true" className="text-ink-2">
          –
        </span>
        <label className="flex-1">
          <span className="sr-only">Maximum acceptance rate</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            placeholder="Max"
            value={high}
            onChange={(event) => setHigh(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => event.key === "Enter" && commit()}
            className={inputClass}
          />
        </label>
      </div>
    </fieldset>
  );
}

export function AdvancedOptions({ query, update }: { query: ProblemsQuery; update: (patch: Partial<ProblemsQuery>) => void }) {
  return (
    <div className="space-y-3">
      {/* key: re-sync the inputs when the range changes from elsewhere (chips, reset) */}
      <AcceptanceRange
        key={`${query.acceptMin}-${query.acceptMax}`}
        min={query.acceptMin}
        max={query.acceptMax}
        onCommit={(acceptMin, acceptMax) => update({ acceptMin, acceptMax })}
      />
      <FilterOption type="checkbox" label="Bookmarked only" checked={query.bookmarked} onSelect={() => update({ bookmarked: !query.bookmarked })} />
    </div>
  );
}