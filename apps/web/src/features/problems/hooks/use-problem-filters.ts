"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type { ProblemsQuery } from "../types/problem.types";
import { countActiveFilters } from "../utils/problem-filters";
import { parseProblemsQuery, toSearchParams } from "../utils/search-params";

const FILTER_RESET: Partial<ProblemsQuery> = {
  difficulty: null,
  status: null,
  topics: [],
  acceptMin: null,
  acceptMax: null,
  bookmarked: false,
};

/** The URL is the single source of truth, so filters survive back/forward, reloads and shared links. */
export function useProblemFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const query = useMemo(() => parseProblemsQuery(new URLSearchParams(searchParams.toString())), [searchParams]);

  const update = useCallback(
    (patch: Partial<ProblemsQuery>) => {
      // Any change other than paging itself returns to page 1.
      const next: ProblemsQuery = { ...query, ...patch, page: patch.page ?? 1 };
      const qs = toSearchParams(next).toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [query, pathname, router],
  );

  const resetFilters = useCallback(() => update(FILTER_RESET), [update]);

  return { query, update, resetFilters, activeCount: countActiveFilters(query) };
}