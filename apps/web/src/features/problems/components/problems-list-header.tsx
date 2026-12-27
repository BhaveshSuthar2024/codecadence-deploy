import { Select } from "@/components/ui/select";
import { SORT_OPTIONS } from "../constants";
import type { SortKey } from "../types/problem.types";

interface ProblemsListHeaderProps {
  total?: number;
  sort: SortKey;
  onSortChange: (sort: SortKey) => void;
}

export function ProblemsListHeader({ total, sort, onSortChange }: ProblemsListHeaderProps) {
  return (
    <div className="flex flex-col items-start gap-2 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-3">
      <div className="flex items-baseline gap-2">
        <h2 className="text-sm font-semibold text-ink">Problem set</h2>
        <p role="status" className="text-[13px] tabular-nums text-ink-2">
          {total === undefined ? "" : `${total} ${total === 1 ? "problem" : "problems"}`}
        </p>
      </div>
      <label className="flex min-w-0 items-center gap-2 text-[13px] text-ink-2">
        Sort by
        <Select className="max-w-[9.5rem] truncate sm:max-w-none" value={sort} onChange={(event) => onSortChange(event.target.value as SortKey)}>
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </label>
    </div>
  );
}