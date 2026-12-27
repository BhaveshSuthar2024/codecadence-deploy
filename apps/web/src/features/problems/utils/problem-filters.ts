import { DIFFICULTY_RANK, topicLabel } from "../constants";
import type {
  Problem,
  ProblemsPage,
  ProblemsQuery,
} from "../types/problem.types";

function matchesSearch(problem: Problem, rawQuery: string) {
  const tokens = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const text = [
    problem.title,
    problem.slug,
    ...problem.topics.map(topicLabel),
    ...problem.topics,
  ]
    .join(" ")
    .toLowerCase();

  return tokens.every((token) => {
    const numeric = token.replace(/^#/, "");
    if (/^\d+$/.test(numeric) && Number(numeric) === problem.problemNumber)
      return true; // exact problem number
    return text.includes(token.replace(/^#/, ""));
  });
}

function matchesFilters(problem: Problem, query: ProblemsQuery) {
  if (query.difficulty && problem.difficulty !== query.difficulty) return false;
  if (query.status && problem.status !== query.status) return false;
  if (query.bookmarked && !problem.isBookmarked) return false;
  // Any selected topic matches (so adding topics widens the list).
  if (
    query.topics.length > 0 &&
    !problem.topics.some((topic) => query.topics.includes(topic))
  )
    return false;
  if (
    query.acceptMin !== null &&
    (problem.acceptanceRate === null ||
      problem.acceptanceRate < query.acceptMin)
  )
    return false;
  if (
    query.acceptMax !== null &&
    (problem.acceptanceRate === null ||
      problem.acceptanceRate > query.acceptMax)
  )
    return false;
  return matchesSearch(problem, query.q);
}

// Every sort ends with the problem number, so the order is always deterministic.
function compare(query: ProblemsQuery) {
  return (a: Problem, b: Problem) => {
    switch (query.sort) {
      case "id-desc":
        return b.problemNumber - a.problemNumber;
      case "acceptance":
        return (
          (b.acceptanceRate ?? -1) - (a.acceptanceRate ?? -1) ||
          a.problemNumber - b.problemNumber
        );
      case "difficulty":
        return (
          DIFFICULTY_RANK[a.difficulty] - DIFFICULTY_RANK[b.difficulty] ||
          a.problemNumber - b.problemNumber
        );
      case "newest":
        return (
          b.createdAt.localeCompare(a.createdAt) ||
          b.problemNumber - a.problemNumber
        );
      default:
        return a.problemNumber - b.problemNumber;
    }
  };
}

/** Pure search + filter + sort + paginate. The mock service uses it; the real API does this server-side. */
export function applyProblemsQuery(
  all: readonly Problem[],
  query: ProblemsQuery,
): ProblemsPage {
  const matching = all
    .filter((problem) => matchesFilters(problem, query))
    .sort(compare(query));
  const total = matching.length;
  const pageCount = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(Math.max(1, query.page), pageCount);
  const start = (page - 1) * query.pageSize;

  return {
    items: matching.slice(start, start + query.pageSize),
    total,
    totalAvailable: all.length,
    page,
    pageSize: query.pageSize,
    pageCount,
  };
}

/** Number of active filters (search, sort and paging are not filters). */
export function countActiveFilters(query: ProblemsQuery) {
  return (
    (query.difficulty ? 1 : 0) +
    (query.status ? 1 : 0) +
    query.topics.length +
    (query.acceptMin !== null || query.acceptMax !== null ? 1 : 0) +
    (query.bookmarked ? 1 : 0)
  );
}
