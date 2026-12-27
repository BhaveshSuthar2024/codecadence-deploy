"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";

import { listProblems, setProblemBookmark } from "../services/problems-service";
import type { ProblemsPage, ProblemsQuery } from "../types/problem.types";

const KEY = ["problems"] as const;

export function useProblems(query: ProblemsQuery) {
  return useQuery({
    queryKey: [...KEY, query],
    queryFn: () => listProblems(query),
    placeholderData: keepPreviousData, // keep the old rows visible while a new filter loads
  });
}

/** Optimistic: the icon flips immediately and is rolled back (with a toast) only if the request fails. */
export function useToggleBookmark() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, value }: { id: string; value: boolean }) =>
      setProblemBookmark(id, value),
    onMutate: async ({ id, value }) => {
      await queryClient.cancelQueries({ queryKey: KEY });
      const previous = queryClient.getQueriesData<ProblemsPage>({
        queryKey: KEY,
      });
      queryClient.setQueriesData<ProblemsPage>(
        { queryKey: KEY },
        (page) =>
          page && {
            ...page,
            items: page.items.map((problem) =>
              problem.id === id ? { ...problem, isBookmarked: value } : problem,
            ),
          },
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      context?.previous.forEach(([key, data]) =>
        queryClient.setQueryData(key, data),
      );
      toast.error("Couldn’t update the bookmark. Please try again.");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
