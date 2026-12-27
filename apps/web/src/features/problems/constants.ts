import type {
  Difficulty,
  PageSize,
  ProblemStatus,
  ProblemsQuery,
  SortKey,
} from "./types/problem.types";

export const DIFFICULTIES: readonly Difficulty[] = [
  "beginner",
  "easy",
  "medium",
  "hard",
];
export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  beginner: "Beginner",
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};
export const DIFFICULTY_RANK: Record<Difficulty, number> = {
  beginner: 0,
  easy: 1,
  medium: 2,
  hard: 3,
};

export const STATUSES: readonly ProblemStatus[] = [
  "todo",
  "attempted",
  "solved",
];
export const STATUS_LABELS: Record<ProblemStatus, string> = {
  todo: "Todo",
  attempted: "Attempted",
  solved: "Solved",
};

export const PAGE_SIZES: readonly PageSize[] = [25, 50, 100];

export const SORT_OPTIONS: readonly { value: SortKey; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "id-desc", label: "Problem ID, newest first" },
  { value: "acceptance", label: "Acceptance rate" },
  { value: "difficulty", label: "Difficulty" },
  { value: "newest", label: "Recently added" },
];

export interface Topic {
  slug: string;
  /** Label used in the filter list. */
  label: string;
  /** Shorter label shown under a problem title. Defaults to `label`. */
  tag?: string;
  /** Offered in the Topics filter. Other topics are still shown as tags and searchable. */
  filterable: boolean;
}

export const TOPICS: readonly Topic[] = [
  { slug: "array", label: "Arrays", tag: "Array", filterable: true },
  { slug: "string", label: "Strings", tag: "String", filterable: true },
  { slug: "hash-table", label: "Hash Table", filterable: true },
  { slug: "two-pointers", label: "Two Pointers", filterable: true },
  { slug: "binary-search", label: "Binary Search", filterable: true },
  { slug: "stack", label: "Stack", filterable: true },
  { slug: "queue", label: "Queue", filterable: true },
  { slug: "linked-list", label: "Linked List", filterable: true },
  { slug: "tree", label: "Trees", tag: "Tree", filterable: true },
  { slug: "graph", label: "Graphs", tag: "Graph", filterable: true },
  {
    slug: "dynamic-programming",
    label: "Dynamic Programming",
    filterable: true,
  },
  { slug: "greedy", label: "Greedy", filterable: true },
  { slug: "backtracking", label: "Backtracking", filterable: true },
  { slug: "sorting", label: "Sorting", filterable: true },
  {
    slug: "heap",
    label: "Heap / Priority Queue",
    tag: "Heap",
    filterable: true,
  },
  { slug: "sliding-window", label: "Sliding Window", filterable: false },
  { slug: "bfs", label: "BFS", filterable: false },
  { slug: "dfs", label: "DFS", filterable: false },
  { slug: "math", label: "Math", filterable: false },
];

const TOPIC_BY_SLUG = new Map(TOPICS.map((topic) => [topic.slug, topic]));

export const FILTER_TOPICS = TOPICS.filter((topic) => topic.filterable);

export function topicLabel(slug: string) {
  return TOPIC_BY_SLUG.get(slug)?.label ?? slug;
}

export function topicTag(slug: string) {
  const topic = TOPIC_BY_SLUG.get(slug);
  return topic?.tag ?? topic?.label ?? slug;
}

export const DEFAULT_QUERY: ProblemsQuery = {
  q: "",
  difficulty: null,
  status: null,
  topics: [],
  acceptMin: null,
  acceptMax: null,
  bookmarked: false,
  sort: "default",
  page: 1,
  pageSize: 25,
};
