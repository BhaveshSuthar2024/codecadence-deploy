import {
  DEFAULT_QUERY,
  DIFFICULTIES,
  PAGE_SIZES,
  SORT_OPTIONS,
  STATUSES,
  TOPICS,
} from "../constants";
import type {
  Difficulty,
  PageSize,
  ProblemStatus,
  ProblemsQuery,
  SortKey,
} from "../types/problem.types";

const KNOWN_TOPICS = new Set(TOPICS.map((topic) => topic.slug));

function pick<T extends string>(
  value: string | null,
  allowed: readonly T[],
): T | null {
  return allowed.find((item) => item === value) ?? null;
}

function percent(value: string | null) {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : null;
}

/** URL -> query. Anything unknown or malformed falls back to the default, so bad links never break the page. */
export function parseProblemsQuery(params: URLSearchParams): ProblemsQuery {
  const page = Number.parseInt(params.get("page") ?? "", 10);
  const pageSize = Number(params.get("pageSize"));

  return {
    q: (params.get("q") ?? "").trim().slice(0, 100),
    difficulty: pick<Difficulty>(params.get("difficulty"), DIFFICULTIES),
    status: pick<ProblemStatus>(params.get("status"), STATUSES),
    topics: (params.get("topic") ?? "")
      .split(",")
      .filter(
        (slug, index, all) =>
          KNOWN_TOPICS.has(slug) && all.indexOf(slug) === index,
      ),
    acceptMin: percent(params.get("acceptMin")),
    acceptMax: percent(params.get("acceptMax")),
    bookmarked: params.get("bookmarked") === "1",
    sort:
      pick<SortKey>(
        params.get("sort"),
        SORT_OPTIONS.map((option) => option.value),
      ) ?? DEFAULT_QUERY.sort,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize: (PAGE_SIZES.find((size) => size === pageSize) ??
      DEFAULT_QUERY.pageSize) as PageSize,
  };
}

/** Query -> URL. Defaults are omitted to keep links short, e.g. /problems?difficulty=medium&topic=array */
export function toSearchParams(query: ProblemsQuery) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.difficulty) params.set("difficulty", query.difficulty);
  if (query.status) params.set("status", query.status);
  if (query.topics.length > 0) params.set("topic", query.topics.join(","));
  if (query.acceptMin !== null)
    params.set("acceptMin", String(query.acceptMin));
  if (query.acceptMax !== null)
    params.set("acceptMax", String(query.acceptMax));
  if (query.bookmarked) params.set("bookmarked", "1");
  if (query.sort !== DEFAULT_QUERY.sort) params.set("sort", query.sort);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.pageSize !== DEFAULT_QUERY.pageSize)
    params.set("pageSize", String(query.pageSize));
  return params;
}
