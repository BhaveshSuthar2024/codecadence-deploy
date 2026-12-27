import type { Difficulty, Problem } from "../types/problem.types";

// Mock data only. Replaced by the API response when the backend exists.
// Tuple: [title, difficulty, comma-separated topic slugs]
type Seed = readonly [string, "B" | "E" | "M" | "H", string];

const SEEDS: readonly Seed[] = [
  ["Two Sum", "E", "array,hash-table"],
  ["Valid Parentheses", "E", "string,stack"],
  ["Merge Two Sorted Lists", "E", "linked-list"],
  ["Best Time to Buy and Sell Stock", "E", "array"],
  ["Maximum Subarray", "M", "array,dynamic-programming"],
  [
    "Longest Substring Without Repeating Characters",
    "M",
    "string,sliding-window",
  ],
  ["Container With Most Water", "M", "array,two-pointers"],
  ["3Sum", "M", "array,two-pointers"],
  ["Binary Tree Level Order Traversal", "M", "tree,bfs"],
  ["Number of Islands", "M", "graph,dfs"],
  ["Median of Two Sorted Arrays", "H", "array,binary-search"],
  ["Trapping Rain Water", "H", "array,two-pointers"],
  ["Palindrome Number", "E", "math"],
  ["Reverse Linked List", "E", "linked-list"],
  ["Contains Duplicate", "E", "array,hash-table,sorting"],
  ["Valid Anagram", "E", "string,hash-table,sorting"],
  ["Binary Search", "E", "array,binary-search"],
  ["Climbing Stairs", "E", "dynamic-programming"],
  ["Invert Binary Tree", "E", "tree,dfs"],
  ["Maximum Depth of Binary Tree", "E", "tree,dfs"],
  ["Min Stack", "M", "stack"],
  ["Implement Queue using Stacks", "E", "stack,queue"],
  ["Merge Intervals", "M", "array,sorting"],
  ["Group Anagrams", "M", "array,hash-table,string,sorting"],
  ["Top K Frequent Elements", "M", "array,hash-table,heap"],
  ["Product of Array Except Self", "M", "array"],
  ["Valid Sudoku", "M", "array,hash-table"],
  ["Longest Consecutive Sequence", "M", "array,hash-table"],
  [
    "Two Sum II - Input Array Is Sorted",
    "M",
    "array,two-pointers,binary-search",
  ],
  ["Find Minimum in Rotated Sorted Array", "M", "array,binary-search"],
  ["Search in Rotated Sorted Array", "M", "array,binary-search"],
  ["Reorder List", "M", "linked-list,two-pointers,stack"],
  ["Remove Nth Node From End of List", "M", "linked-list,two-pointers"],
  ["Linked List Cycle", "E", "linked-list,two-pointers"],
  ["Add Two Numbers", "M", "linked-list,math"],
  ["Lowest Common Ancestor of a Binary Search Tree", "M", "tree"],
  ["Validate Binary Search Tree", "M", "tree,dfs"],
  ["Kth Smallest Element in a BST", "M", "tree,dfs"],
  ["Binary Tree Right Side View", "M", "tree,bfs"],
  ["Course Schedule", "M", "graph,dfs,bfs"],
  ["Clone Graph", "M", "graph,dfs,bfs"],
  ["Rotting Oranges", "M", "graph,bfs"],
  ["Pacific Atlantic Water Flow", "M", "graph,dfs"],
  ["Word Ladder", "H", "graph,bfs"],
  ["House Robber", "M", "dynamic-programming"],
  ["Coin Change", "M", "dynamic-programming"],
  ["Longest Increasing Subsequence", "M", "dynamic-programming,binary-search"],
  ["Unique Paths", "M", "dynamic-programming"],
  ["Word Break", "M", "dynamic-programming,string"],
  ["Edit Distance", "H", "dynamic-programming,string"],
  ["Jump Game", "M", "array,greedy,dynamic-programming"],
  ["Gas Station", "M", "array,greedy"],
  ["Partition Labels", "M", "string,greedy,two-pointers"],
  ["Subsets", "M", "array,backtracking"],
  ["Permutations", "M", "array,backtracking"],
  ["Combination Sum", "M", "array,backtracking"],
  ["N-Queens", "H", "backtracking"],
  ["Letter Combinations of a Phone Number", "M", "string,backtracking"],
  ["Kth Largest Element in an Array", "M", "heap,sorting"],
  ["Merge k Sorted Lists", "H", "linked-list,heap"],
  ["Find Median from Data Stream", "H", "heap"],
  ["Daily Temperatures", "M", "array,stack"],
  ["Largest Rectangle in Histogram", "H", "array,stack"],
  ["Evaluate Reverse Polish Notation", "M", "array,stack"],
  ["Sort Colors", "M", "array,two-pointers,sorting"],
  ["Minimum Window Substring", "H", "string,sliding-window,hash-table"],
  ["Longest Palindromic Substring", "M", "string,dynamic-programming"],
  ["Palindromic Substrings", "M", "string,dynamic-programming"],
  ["Spiral Matrix", "M", "array"],
  ["Rotate Image", "M", "array"],
  ["Task Scheduler", "M", "array,greedy,heap"],
  ["Sliding Window Maximum", "H", "array,sliding-window,heap"],
  ["Sum of Two Numbers", "B", "math"],
];

const DIFFICULTY: Record<Seed[1], Difficulty> = {
  B: "beginner",
  E: "easy",
  M: "medium",
  H: "hard",
};
const BASE_RATE: Record<Difficulty, number> = {
  beginner: 60,
  easy: 52,
  medium: 40,
  hard: 30,
};

const SOLVED = new Set([1, 2, 4, 14, 17, 18, 19, 20]);
const ATTEMPTED = new Set([5, 6, 10, 13, 21, 45]);
const BOOKMARKED = new Set([8, 11, 25]);

function slugify(title: string) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const START = Date.UTC(2024, 0, 1);

export const MOCK_PROBLEMS: readonly Problem[] = SEEDS.map(
  ([title, level, topics], index) => {
    const problemNumber = index + 1;
    const id = `mock-${problemNumber}`;
    const difficulty = DIFFICULTY[level];
    return {
      id,
      problemNumber,
      slug: slugify(title),
      title,
      difficulty,
      topics: topics.split(","),
      acceptanceRate:
        Math.round(
          (BASE_RATE[difficulty] +
            ((problemNumber * 17) % 23) +
            ((problemNumber * 7) % 10) / 10) *
            10,
        ) / 10,
      status: SOLVED.has(problemNumber)
        ? "solved"
        : ATTEMPTED.has(problemNumber)
          ? "attempted"
          : "todo",
      isBookmarked: BOOKMARKED.has(problemNumber),
      createdAt: new Date(START + problemNumber * 4 * 86_400_000).toISOString(),
    };
  },
);
