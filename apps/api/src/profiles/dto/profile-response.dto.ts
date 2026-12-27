export type ProfileDifficulty = 'BEGINNER' | 'EASY' | 'MEDIUM' | 'HARD';
export type DifficultyCounts = Record<ProfileDifficulty, number>;
export type EligibleProfileVerdict =
  | 'ACCEPTED'
  | 'WRONG_ANSWER'
  | 'COMPILE_ERROR'
  | 'RUNTIME_ERROR'
  | 'TIME_LIMIT_EXCEEDED'
  | 'MEMORY_LIMIT_EXCEEDED'
  | 'OUTPUT_LIMIT_EXCEEDED';

export interface ProfileIdentityDto {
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

export interface ProfileCalculationDto {
  activityTimezone: string;
  calculationPolicy: 'PUBLISHED_ELIGIBLE_V1';
  asOf: string;
}

export interface ProfileSummaryDto extends ProfileCalculationDto {
  profile: ProfileIdentityDto;
  statistics: {
    uniqueSolved: number;
    solvedByDifficulty: DifficultyCounts;
    publishedProblemsByDifficulty: DifficultyCounts;
    eligibleSubmissions: number;
    acceptedSubmissions: number;
    acceptanceRatePercent: number | null;
    currentStreak: number;
    longestStreak: number;
    totalActiveDays: number;
    languages: { name: string; slug: string; uniqueSolved: number }[];
  };
}

export interface ProfileActivityDto extends ProfileCalculationDto {
  from: string;
  to: string;
  days: {
    date: string;
    eligibleSubmissions: number;
    acceptedSubmissions: number;
  }[];
}

export interface ProfileSubmissionsDto {
  items: {
    problem: { title: string; slug: string; difficulty: ProfileDifficulty };
    language: { name: string; slug: string };
    verdict: EligibleProfileVerdict;
    createdAt: string;
  }[];
  nextCursor: string | null;
  totalEligibleSubmissions: number;
  asOf: string;
}

export interface OwnerProfileSubmissionsDto extends Omit<
  ProfileSubmissionsDto,
  'items'
> {
  items: (ProfileSubmissionsDto['items'][number] & { id: string })[];
}
