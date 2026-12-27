// Recovered visual-only contracts from 9707b18. Never use as API response types.
type ProfileDifficulty = "easy" | "medium" | "hard";

export type AchievementCategory =
  "Problem milestones" | "Consistency" | "Difficulty" | "Topics" | "Languages";

export interface IllustrativeStatistics {
  memoryLimitExceeded?: number;
  problemsSolved: number;
  acceptedSubmissions: number;
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
  globalRank: number | null;
  totalSubmissions: number;
  wrongAnswers: number;
  runtimeErrors: number;
  timeLimitExceeded: number;
  publishedProblems: number;
  beginnerSolved: number;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  averageProblemsPerWeek: number;
  averageAttemptsPerSolvedProblem: number;
}

export interface IllustrativeContributionDay {
  date: string;
  acceptedSubmissions: number;
  uniqueProblemsSolved: number;
}

export interface TopicStatistics {
  slug: string;
  name: string;
  solved: number;
  total: number | null;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
}

export interface IllustrativeLanguage {
  name: string;
  submissions: number;
  accepted: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  earnedAt: string | null;
  progress: number;
  goal: number;
  featured: boolean;
  icon: "sparkles" | "target" | "flame" | "trophy" | "code" | "tree" | "layers";
}

export interface PersonalRecord {
  label: string;
  value: string;
  description: string;
}

export interface IllustrativeActivity {
  id: string;
  kind: "solved" | "achievement" | "milestone";
  description: string;
  title: string;
  date: string;
  difficulty?: ProfileDifficulty;
  language?: string;
}
