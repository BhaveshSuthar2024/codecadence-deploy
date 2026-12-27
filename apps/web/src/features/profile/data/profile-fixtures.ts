// Visual restoration source: 9707b18. Only render inside ComingSoonOverlay.
// No account identity, API calls, live statistics mapping, or submission history is supplied here.
import type {
  Achievement,
  IllustrativeStatistics,
  TopicStatistics,
  IllustrativeLanguage,
  IllustrativeActivity,
  PersonalRecord,
  IllustrativeContributionDay as ContributionDay,
} from "./profile-illustration.types";

const achievements: Achievement[] = [
  {
    id: "first-steps",
    title: "First Steps",
    description: "Solved your first programming problem.",
    category: "Problem milestones",
    earnedAt: "2025-01-08",
    progress: 1,
    goal: 1,
    featured: true,
    icon: "sparkles",
  },
  {
    id: "century-club",
    title: "Century Club",
    description: "Solve 100 unique problems.",
    category: "Problem milestones",
    earnedAt: "2025-04-19",
    progress: 100,
    goal: 100,
    featured: true,
    icon: "target",
  },
  {
    id: "consistency",
    title: "Consistency",
    description: "Practice for 30 consecutive days.",
    category: "Consistency",
    earnedAt: "2025-07-14",
    progress: 30,
    goal: 30,
    featured: true,
    icon: "flame",
  },
  {
    id: "five-hundred",
    title: "Five Hundred",
    description: "Solve 500 unique problems.",
    category: "Problem milestones",
    earnedAt: null,
    progress: 284,
    goal: 500,
    featured: false,
    icon: "trophy",
  },
  {
    id: "hard-thinker",
    title: "Hard Thinker",
    description: "Solve 25 hard problems.",
    category: "Difficulty",
    earnedAt: null,
    progress: 18,
    goal: 25,
    featured: false,
    icon: "target",
  },
  {
    id: "tree-climber",
    title: "Tree Climber",
    description: "Solve 25 tree problems.",
    category: "Topics",
    earnedAt: null,
    progress: 17,
    goal: 25,
    featured: false,
    icon: "tree",
  },
  {
    id: "polyglot",
    title: "Polyglot",
    description: "Submit accepted solutions in three languages.",
    category: "Languages",
    earnedAt: "2025-10-02",
    progress: 3,
    goal: 3,
    featured: false,
    icon: "code",
  },
  {
    id: "thousand-club",
    title: "Thousand Club",
    description: "Solve 1,000 unique problems.",
    category: "Problem milestones",
    earnedAt: null,
    progress: 284,
    goal: 1000,
    featured: false,
    icon: "layers",
  },
];

export const UNAVAILABLE_ARTWORK: {
  statistics: IllustrativeStatistics;
  topics: TopicStatistics[];
  languages: IllustrativeLanguage[];
  activities: IllustrativeActivity[];
  records: PersonalRecord[];
  achievements: Achievement[];
  header: {
    organization: string | null;
    level: string | null;
    globalRank: number | null;
  };
} = {
  statistics: {
    problemsSolved: 296,
    acceptedSubmissions: 431,
    currentStreak: 8,
    longestStreak: 34,
    activeDays: 172,
    globalRank: null,
    totalSubmissions: 716,
    wrongAnswers: 198,
    runtimeErrors: 41,
    timeLimitExceeded: 46,
    publishedProblems: 680,
    beginnerSolved: 12,
    easySolved: 146,
    mediumSolved: 112,
    hardSolved: 26,
    averageProblemsPerWeek: 4.2,
    averageAttemptsPerSolvedProblem: 2.5,
  },
  topics: [
    {
      slug: "array",
      name: "Arrays",
      solved: 74,
      total: 130,
      easySolved: 41,
      mediumSolved: 28,
      hardSolved: 5,
    },
    {
      slug: "string",
      name: "Strings",
      solved: 42,
      total: 88,
      easySolved: 21,
      mediumSolved: 17,
      hardSolved: 4,
    },
    {
      slug: "binary-search",
      name: "Binary Search",
      solved: 30,
      total: 56,
      easySolved: 12,
      mediumSolved: 15,
      hardSolved: 3,
    },
    {
      slug: "linked-list",
      name: "Linked Lists",
      solved: 24,
      total: 41,
      easySolved: 15,
      mediumSolved: 8,
      hardSolved: 1,
    },
    {
      slug: "tree",
      name: "Trees",
      solved: 38,
      total: 73,
      easySolved: 15,
      mediumSolved: 19,
      hardSolved: 4,
    },
    {
      slug: "graph",
      name: "Graphs",
      solved: 21,
      total: 62,
      easySolved: 5,
      mediumSolved: 11,
      hardSolved: 5,
    },
    {
      slug: "dynamic-programming",
      name: "Dynamic Programming",
      solved: 33,
      total: 94,
      easySolved: 8,
      mediumSolved: 17,
      hardSolved: 8,
    },
    {
      slug: "greedy",
      name: "Greedy",
      solved: 18,
      total: 48,
      easySolved: 9,
      mediumSolved: 8,
      hardSolved: 1,
    },
    {
      slug: "sorting",
      name: "Sorting",
      solved: 26,
      total: 52,
      easySolved: 14,
      mediumSolved: 10,
      hardSolved: 2,
    },
    {
      slug: "stack",
      name: "Stack",
      solved: 19,
      total: 34,
      easySolved: 9,
      mediumSolved: 9,
      hardSolved: 1,
    },
  ],
  languages: [
    { name: "Python", submissions: 312, accepted: 203 },
    { name: "C++", submissions: 261, accepted: 174 },
    { name: "JavaScript", submissions: 143, accepted: 54 },
  ],
  activities: [
    {
      id: "activity-1",
      kind: "solved",
      description: "Solved a problem",
      title: "Binary Tree Level Order Traversal",
      date: "2026-11-14T10:30:00.000Z",
      difficulty: "medium",
      language: "Python",
    },
    {
      id: "activity-2",
      kind: "achievement",
      description: "Earned an achievement",
      title: "Polyglot",
      date: "2026-11-10T09:00:00.000Z",
    },
    {
      id: "activity-3",
      kind: "solved",
      description: "Solved a problem",
      title: "Valid Parentheses",
      date: "2026-11-08T16:20:00.000Z",
      difficulty: "easy",
      language: "C++",
    },
    {
      id: "activity-4",
      kind: "milestone",
      description: "Reached a milestone",
      title: "250 problems solved",
      date: "2026-11-02T12:15:00.000Z",
    },
    {
      id: "activity-5",
      kind: "solved",
      description: "Solved a problem",
      title: "Number of Islands",
      date: "2026-10-30T08:45:00.000Z",
      difficulty: "medium",
      language: "Python",
    },
    {
      id: "activity-6",
      kind: "solved",
      description: "Solved a problem",
      title: "Merge Intervals",
      date: "2026-10-26T14:10:00.000Z",
      difficulty: "medium",
      language: "JavaScript",
    },
  ],
  records: [
    {
      label: "Most solved in one day",
      value: "7 problems",
      description: "A focused practice day",
    },
    {
      label: "Best active week",
      value: "6 days",
      description: "Six days of practice in one week",
    },
    {
      label: "Longest streak",
      value: "34 days",
      description: "A personal consistency record",
    },
    {
      label: "Most active month",
      value: "October",
      description: "2026 · 28 active days",
    },
    {
      label: "Accepted in one day",
      value: "12 submissions",
      description: "A personal submission record",
    },
  ],
  achievements,
  header: {
    organization: "Independent developer",
    level: "Problem Solver",
    globalRank: null,
  },
};

export function getIllustrativeContributionYear(
  year: number,
): ContributionDay[] {
  const start = new Date(Date.UTC(year, 0, 1));
  const lastDemoDate = Date.UTC(2026, 10, 15);
  const daysInYear = Math.max(
    0,
    year <= 2026
      ? Math.min(
          (Date.UTC(year + 1, 0, 1) - start.getTime()) / 86_400_000,
          Math.floor((lastDemoDate - start.getTime()) / 86_400_000) + 1,
        )
      : 0,
  );

  return Array.from({ length: daysInYear }, (_, index) => {
    const date = new Date(start.getTime() + index * 86_400_000);
    const seed = Math.imul(index + year * 31, 0x45d9f3b);
    const roll = ((seed ^ (seed >>> 16)) >>> 0) / 0x1_0000_0000;
    const acceptedSubmissions =
      roll < 0.45 ? 0 : roll < 0.66 ? 1 : roll < 0.81 ? 2 : roll < 0.94 ? 3 : 4;
    return {
      date: date.toISOString().slice(0, 10),
      acceptedSubmissions,
      uniqueProblemsSolved:
        acceptedSubmissions === 0 || roll < 0.62 ? 0 : roll > 0.94 ? 2 : 1,
    };
  });
}
