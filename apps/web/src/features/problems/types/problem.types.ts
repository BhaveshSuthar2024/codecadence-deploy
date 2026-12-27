export type Difficulty = "beginner" | "easy" | "medium" | "hard";
export type ProblemStatus = "todo" | "attempted" | "solved";
export type SortKey =
  "default" | "id-desc" | "acceptance" | "difficulty" | "newest";
export type PageSize = 25 | 50 | 100;

/** Shape intended to match the future API. UI-only concerns (labels, colours) live elsewhere. */
export interface Problem {
  /** Database UUID; used for user-specific mutations. */
  id: string;
  /** Stable public number displayed in the list. */
  problemNumber: number;
  slug: string;
  title: string;
  difficulty: Difficulty;
  /** Topic slugs, e.g. "hash-table". Labels are resolved in the UI layer. */
  topics: string[];
  /** Percentage, 0 to 100. */
  acceptanceRate: number | null;
  status: ProblemStatus;
  isBookmarked: boolean;
  /** ISO 8601 */
  createdAt: string;
}

export interface ProblemsQuery {
  q: string;
  difficulty: Difficulty | null;
  status: ProblemStatus | null;
  topics: string[];
  acceptMin: number | null;
  acceptMax: number | null;
  bookmarked: boolean;
  sort: SortKey;
  page: number;
  pageSize: PageSize;
}

export interface ProblemsPage {
  items: Problem[];
  /** Problems matching the query, before pagination. */
  total: number;
  /** Problems that exist at all, ignoring the query (distinguishes "empty" from "no results"). */
  totalAvailable: number;
  page: number;
  pageSize: PageSize;
  pageCount: number;
}
