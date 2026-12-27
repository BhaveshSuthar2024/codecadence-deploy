"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import {
  getSubmissionHistory,
  submissionKeys,
} from "../../services/submission-service";
import { submissionErrorMessage } from "../../lib/submission-session";
import { metricLabel, submissionLabel } from "./submission-result";
import type { SubmissionSummary } from "../../types/submission.types";

export function SubmissionHistory({
  userId,
  problemId,
  onInspect,
}: {
  userId: string;
  problemId: string;
  onInspect: (id: string, item?: SubmissionSummary) => void;
}) {
  const query = useInfiniteQuery({
    queryKey: submissionKeys.history(userId, problemId),
    queryFn: ({ pageParam, signal }) =>
      getSubmissionHistory(problemId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  if (query.isPending)
    return (
      <p role="status" className="py-8 text-center text-sm text-ink-2">
        Loading your submissions…
      </p>
    );
  return (
    <section aria-label="Your submissions" className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-ink">Your submissions</h2>
        <p className="mt-1 text-xs text-ink-2">
          Your latest attempts, newest first.
        </p>
      </div>
      {query.isError && (
        <div role="alert" className="text-xs text-ink-2">
          {submissionErrorMessage(query.error)}{" "}
          <button
            type="button"
            className="focus-ring rounded border border-line px-2 py-1"
            onClick={() => void query.refetch()}
          >
            Retry history
          </button>
        </div>
      )}
      {!query.isError && items.length === 0 && (
        <p className="rounded-lg border border-line p-6 text-center text-sm text-ink-2">
          No submissions yet. Your attempts will appear here.
        </p>
      )}
      <ul className="divide-y divide-line">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onInspect(item.id, item)}
              className="focus-ring w-full space-y-2 rounded-md px-2 py-4 text-left hover:bg-hover"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`text-sm font-semibold ${item.verdict === "ACCEPTED" ? "text-emerald-500" : "text-ink"}`}
                >
                  {submissionLabel(item)}
                </span>
                <span className="text-xs text-ink-2">{item.language.name}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-[11px] tabular-nums text-ink-2">
                <span>
                  {metricLabel(item.runtimeMs, "ms")} ·{" "}
                  {metricLabel(item.memoryKb, "KB")}
                </span>
                <time dateTime={item.createdAt}>
                  {new Date(item.createdAt).toLocaleString()}
                </time>
              </div>
            </button>
          </li>
        ))}
      </ul>
      {query.hasNextPage && (
        <button
          type="button"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
          className="focus-ring w-full rounded-md border border-line px-3 py-2 text-xs text-ink hover:bg-hover disabled:opacity-50"
        >
          {query.isFetchingNextPage ? "Loading…" : "Load more submissions"}
        </button>
      )}
    </section>
  );
}
