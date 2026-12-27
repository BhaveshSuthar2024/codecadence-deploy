import { ChevronLeft, ChevronRight } from "lucide-react";

import { controlStyles } from "@/components/ui/control";
import { Select } from "@/components/ui/select";
import { PAGE_SIZES } from "../constants";
import type { PageSize, ProblemsPage } from "../types/problem.types";

interface ProblemsPaginationProps {
  data: ProblemsPage;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSize) => void;
}

export function ProblemsPagination({ data, onPageChange, onPageSizeChange }: ProblemsPaginationProps) {
  const { page, pageSize, pageCount, total } = data;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-col gap-3 border-t border-line px-4 py-3 text-[13px] text-ink-2 sm:flex-row sm:items-center sm:justify-between">
      <p role="status">
        Showing <span className="tabular-nums text-ink">{first}–{last}</span> of <span className="tabular-nums text-ink">{total}</span> problems
      </p>

      <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto sm:justify-end">
        <label className="flex items-center gap-2">
          Rows per page
          <Select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value) as PageSize)}>
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
        </label>

        <nav aria-label="Pagination" className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
            className={controlStyles({ className: "h-8 px-2" })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Previous</span>
          </button>
          <span aria-current="page" className="min-w-[5.5rem] text-center tabular-nums text-ink">
            Page {page} of {pageCount}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= pageCount}
            aria-label="Next page"
            className={controlStyles({ className: "h-8 px-2" })}
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      </div>
    </div>
  );
}