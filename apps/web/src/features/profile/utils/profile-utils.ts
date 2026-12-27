import type {
  ContributionDay,
  ProfileDifficulty,
  SubmissionVerdict,
} from "../types/profile.types";
export const difficultyLabels: Record<ProfileDifficulty, string> = {
  BEGINNER: "Beginner",
  EASY: "Easy",
  MEDIUM: "Medium",
  HARD: "Hard",
};
export const difficultyColors: Record<ProfileDifficulty, string> = {
  BEGINNER: "text-indigo-400",
  EASY: "text-easy",
  MEDIUM: "text-medium",
  HARD: "text-hard",
};
export const verdictLabels: Record<SubmissionVerdict, string> = {
  ACCEPTED: "Accepted",
  WRONG_ANSWER: "Wrong Answer",
  COMPILE_ERROR: "Compilation Error",
  RUNTIME_ERROR: "Runtime Error",
  TIME_LIMIT_EXCEEDED: "Time Limit Exceeded",
  MEMORY_LIMIT_EXCEEDED: "Memory Limit Exceeded",
  OUTPUT_LIMIT_EXCEEDED: "Output Limit Exceeded",
};
export function contributionLevel(count: number) {
  return count === 0 ? 0 : count <= 1 ? 1 : count <= 2 ? 2 : count <= 4 ? 3 : 4;
}
export function formatProfileDate(
  value: string,
  options?: Intl.DateTimeFormatOptions,
) {
  const hasDate = Object.keys(options ?? {}).some((key) =>
    ["weekday", "era", "year", "month", "day"].includes(key),
  );
  return new Intl.DateTimeFormat("en", {
    ...(!options?.dateStyle && !hasDate
      ? { dateStyle: "medium" as const }
      : {}),
    timeZone: "UTC",
    ...options,
  }).format(new Date(value));
}
export function activitySummary(days: ContributionDay[]) {
  return days.reduce(
    (summary, day) => ({
      submissions: summary.submissions + day.eligibleSubmissions,
      accepted: summary.accepted + day.acceptedSubmissions,
      activeDays: summary.activeDays + Number(day.eligibleSubmissions > 0),
    }),
    { submissions: 0, accepted: 0, activeDays: 0 },
  );
}
// Date-only strings are calendar labels, never instants in the browser timezone.
export function activityCalendarRange(
  period: "current" | number,
  asOf: string,
  timezone: string,
) {
  if (period === "current") return {};
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(asOf));
  const part = (type: string) =>
    parts.find((item) => item.type === type)!.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  return {
    from: `${period}-01-01`,
    to: period === Number(part("year")) ? today : `${period}-12-31`,
  };
}
