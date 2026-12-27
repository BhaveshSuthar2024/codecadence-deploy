import { apiRequest } from "@/lib/api/client";
import { toSearchParams } from "../utils/search-params";
import type { ProblemsPage, ProblemsQuery } from "../types/problem.types";

export async function listProblems(
  query: ProblemsQuery,
): Promise<ProblemsPage> {
  const search = toSearchParams(query).toString();
  return apiRequest<ProblemsPage>(`/problems${search ? `?${search}` : ""}`);
}

export async function pickRandomProblem(
  query: ProblemsQuery,
): Promise<{ slug: string }> {
  const search = toSearchParams({
    ...query,
    sort: "default",
    page: 1,
  }).toString();
  return apiRequest<{ slug: string }>(
    `/problems/random${search ? `?${search}` : ""}`,
  );
}

export async function setProblemBookmark(
  id: string,
  isBookmarked: boolean,
): Promise<void> {
  await apiRequest<{ isBookmarked: boolean }>(`/problems/${id}/bookmark`, {
    method: "POST",
    body: { isBookmarked },
  });
}
