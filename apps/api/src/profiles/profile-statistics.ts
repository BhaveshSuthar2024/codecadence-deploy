import { BadRequestException } from '@nestjs/common';

// Fixed aliases only; never interpolate user input into this expression.
export const PROFILE_ELIGIBILITY_SQL = `s.status = 'COMPLETED'
  AND s.judged_at IS NOT NULL AND s.judged_at >= s.created_at
  AND s.verdict IN ('ACCEPTED','WRONG_ANSWER','COMPILE_ERROR','RUNTIME_ERROR',
    'TIME_LIMIT_EXCEEDED','MEMORY_LIMIT_EXCEEDED','OUTPUT_LIMIT_EXCEEDED')
  AND p.publication_status = 'PUBLISHED'`;

export const PROFILE_ELIGIBLE_CTE = `WITH eligible AS (
  SELECT s.id,s.problem_id,s.language_id,s.verdict,s.created_at
  FROM submissions s JOIN problems p ON p.id=s.problem_id
  WHERE s.user_id=$1 AND ${PROFILE_ELIGIBILITY_SQL}
    AND s.created_at <= $2::timestamptz AND s.judged_at <= $2::timestamptz
)`;

const dayMs = 86400000;
export function calendarDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new BadRequestException('Invalid calendar date.');
  const parsed = Date.parse(value + 'T00:00:00.000Z');
  if (
    !Number.isFinite(parsed) ||
    new Date(parsed).toISOString().slice(0, 10) !== value ||
    value < '0001-01-01'
  )
    throw new BadRequestException('Invalid calendar date.');
  return parsed / dayMs;
}
export const calendarDate = (day: number) =>
  new Date(day * dayMs).toISOString().slice(0, 10);

export function activityRange(today: string, from?: string, to?: string) {
  const end = to === undefined ? calendarDay(today) : calendarDay(to);
  const start = from === undefined ? end - 365 : calendarDay(from);
  if (start > end || end - start >= 366 || calendarDate(start) < '0001-01-01')
    throw new BadRequestException(
      'Activity range must contain between 1 and 366 calendar days.',
    );
  return { start, end };
}

export function activityStreaks(dates: string[], today: string) {
  const days = [...new Set(dates.map(calendarDay))].sort((a, b) => a - b);
  let longestStreak = 0,
    run = 0,
    previous: number | undefined;
  for (const day of days) {
    run = previous !== undefined && day === previous + 1 ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    previous = day;
  }
  const now = calendarDay(today),
    last = days.at(-1);
  return {
    totalActiveDays: days.length,
    longestStreak,
    currentStreak: last === now || last === now - 1 ? run : 0,
  };
}

export function validIanaTimezone(value: string | null): boolean {
  if (
    !value ||
    value.length > 100 ||
    !/^[A-Za-z][A-Za-z0-9_+\/-]*$/.test(value)
  )
    return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}
