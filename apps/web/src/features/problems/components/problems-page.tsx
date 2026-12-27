"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { recordPracticeDay } from "@/features/app-shell/hooks/use-practice-activity";

import { ActiveFilters } from "./active-filters";
import { DailyPracticeSection } from "./daily-practice-section";
import { ProblemFilters } from "./problem-filters";
import { ProblemsEmptyState } from "./problems-empty-state";
import { ProblemsErrorState } from "./problems-error-state";
import { ProblemsListHeader } from "./problems-list-header";
import { ProblemsPageHeader } from "./problems-page-header";
import { ProblemsPagination } from "./problems-pagination";
import { ProblemPromoCarousel } from "./problem-promo-carousel";
import { ProblemsSkeleton } from "./problems-skeleton";
import { ProblemsTable } from "./problems-table";
import { useProblemFilters } from "../hooks/use-problem-filters";
import { useProblems, useToggleBookmark } from "../hooks/use-problems";
import { pickRandomProblem } from "../services/problems-service";
import { PracticeCalendar } from "./practice-calendar";

export function ProblemsPage() {
  const router = useRouter();
  const { query, update, resetFilters, activeCount } = useProblemFilters();
  const { data, isPending, isError, isFetching, refetch } = useProblems(query);
  const bookmark = useToggleBookmark();
  const listRef = useRef<HTMLDivElement>(null);

  const emptyKind =
    !data || data.items.length > 0
      ? null
      : data.totalAvailable === 0
        ? "none"
        : query.q
          ? "search"
          : "filters";

  function changePage(page: number) {
    update({ page });
    listRef.current?.scrollIntoView({ block: "start" });
  }

  async function handleRandomPick() {
    if (!data || data.total === 0) return;

    try {
      const problem = await pickRandomProblem(query);
      recordPracticeDay();
      router.push(`/problems/${problem.slug}`);
    } catch {
      toast.error("Couldn’t pick a problem. Please try again.");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1680px] flex-col items-start gap-5 px-3 py-4 sm:gap-6 sm:px-6 sm:py-6 lg:px-8 xl:flex-row">
      <div className="min-w-0 w-full flex-1 xl:basis-0">
        <ProblemPromoCarousel />
        <ProblemsPageHeader />
        <DailyPracticeSection />

        <div className="mt-5 sm:mt-6">
          <ProblemFilters
            query={query}
            update={update}
            resetFilters={resetFilters}
            activeCount={activeCount}
            resultCount={data?.total}
            onRandomPick={() => void handleRandomPick()}
          />
          <ActiveFilters query={query} update={update} />

          <div
            ref={listRef}
            className="mt-4 scroll-mt-20 rounded-lg border border-line bg-surface"
          >
            <ProblemsListHeader
              total={data?.total}
              sort={query.sort}
              onSortChange={(sort) => update({ sort })}
            />
            <div className="border-t border-line" aria-busy={isFetching}>
              {isPending && <ProblemsSkeleton />}
              {isError && <ProblemsErrorState onRetry={() => refetch()} />}
              {emptyKind && (
                <ProblemsEmptyState
                  kind={emptyKind}
                  searchText={query.q || undefined}
                  onClearSearch={() => update({ q: "" })}
                  onResetFilters={activeCount > 0 ? resetFilters : undefined}
                />
              )}
              {data && data.items.length > 0 && (
                <div
                  className={
                    isFetching
                      ? "opacity-60 transition-opacity"
                      : "transition-opacity"
                  }
                >
                  <ProblemsTable
                    problems={data.items}
                    onToggleBookmark={(problem) =>
                      bookmark.mutate({
                        id: problem.id,
                        value: !problem.isBookmarked,
                      })
                    }
                  />
                </div>
              )}
            </div>
            {data && data.items.length > 0 && (
              <ProblemsPagination
                data={data}
                onPageChange={changePage}
                onPageSizeChange={(pageSize) => update({ pageSize })}
              />
            )}
          </div>
        </div>
      </div>
      <aside className="w-full xl:sticky xl:top-20 xl:w-[280px] xl:shrink-0">
        <PracticeCalendar />
      </aside>
    </div>
  );
}
