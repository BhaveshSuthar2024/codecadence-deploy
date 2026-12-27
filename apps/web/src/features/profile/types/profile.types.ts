export type ProfileTab = "overview" | "progress" | "achievements" | "activity";
export type ProfileDifficulty = "BEGINNER" | "EASY" | "MEDIUM" | "HARD";
export type DifficultyCounts = Record<ProfileDifficulty, number>;
export type SubmissionVerdict =
  | "ACCEPTED"
  | "WRONG_ANSWER"
  | "COMPILE_ERROR"
  | "RUNTIME_ERROR"
  | "TIME_LIMIT_EXCEEDED"
  | "MEMORY_LIMIT_EXCEEDED"
  | "OUTPUT_LIMIT_EXCEEDED";
export interface UserProfile {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  location: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
  websiteUrl: string | null;
  joinedAt: string;
}
export interface LanguageStatistics {
  name: string;
  slug: string;
  uniqueSolved: number;
}
export interface ProfileStatistics {
  uniqueSolved: number;
  solvedByDifficulty: DifficultyCounts;
  publishedProblemsByDifficulty: DifficultyCounts;
  eligibleSubmissions: number;
  acceptedSubmissions: number;
  acceptanceRatePercent: number | null;
  currentStreak: number;
  longestStreak: number;
  totalActiveDays: number;
  languages: LanguageStatistics[];
}
export interface ProfileCalculation {
  activityTimezone: string;
  calculationPolicy: "PUBLISHED_ELIGIBLE_V1";
  asOf: string;
}
export interface ProfileSummary extends ProfileCalculation {
  profile: UserProfile;
  statistics: ProfileStatistics;
}
export interface ContributionDay {
  date: string;
  eligibleSubmissions: number;
  acceptedSubmissions: number;
}
export interface ProfileActivityResponse extends ProfileCalculation {
  from: string;
  to: string;
  days: ContributionDay[];
}
export interface ActivityRange {
  from?: string;
  to?: string;
}
export interface SubmissionHistoryItem {
  problem: { title: string; slug: string; difficulty: ProfileDifficulty };
  language: { name: string; slug: string };
  verdict: SubmissionVerdict;
  createdAt: string;
}
export interface ProfileSubmissionPage {
  items: SubmissionHistoryItem[];
  nextCursor: string | null;
  totalEligibleSubmissions: number;
  asOf: string;
}
export interface OwnerProfileSubmissionPage extends Omit<
  ProfileSubmissionPage,
  "items"
> {
  items: (SubmissionHistoryItem & { id: string })[];
}
export type ProfilePatch = Partial<
  Pick<
    UserProfile,
    "bio" | "location" | "githubUrl" | "linkedinUrl" | "websiteUrl"
  >
> & { displayName?: string };
