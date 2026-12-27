"use client";

import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

import { controlStyles } from "@/components/ui/control";
import {
  getCurrentPracticeStreak,
  getPracticeDayKey,
  usePracticeActivity,
} from "@/features/app-shell/hooks/use-practice-activity";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const monthFormatter = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});
const dayFormatter = new Intl.DateTimeFormat(undefined, {
  month: "long",
  day: "numeric",
  year: "numeric",
});

export function PracticeCalendar() {
  const activityDays = usePracticeActivity();
  const [visibleMonth, setVisibleMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const todayKey = getPracticeDayKey(new Date());
  const monthStart = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth(),
    1,
  );
  const monthDays = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(
      monthStart.getFullYear(),
      monthStart.getMonth(),
      index - monthStart.getDay() + 1,
    );
    return {
      date,
      isCurrentMonth: date.getMonth() === monthStart.getMonth(),
      isFuture: getPracticeDayKey(date) > todayKey,
      isActive: activityDays.includes(getPracticeDayKey(date)),
    };
  });
  const monthActivityCount = monthDays.filter(
    (day) => day.isCurrentMonth && day.isActive,
  ).length;
  const streak = getCurrentPracticeStreak(activityDays);

  function changeMonth(offset: number) {
    setVisibleMonth(
      (month: Date) =>
        new Date(month.getFullYear(), month.getMonth() + offset, 1),
    );
  }

  return (
    <section
      aria-labelledby="practice-calendar-heading"
      className="rounded-lg border border-line bg-surface p-4"
    >
      <div className="flex items-center justify-between">
        <h2
          id="practice-calendar-heading"
          className="flex items-center gap-2 text-sm font-semibold text-ink"
        >
          <CalendarDays className="h-4 w-4 text-ink-2" aria-hidden="true" />
          Practice activity
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => changeMonth(-1)}
            aria-label="Previous month"
            className={controlStyles({ variant: "ghost", className: "h-7 w-7 px-0" })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => changeMonth(1)}
            aria-label="Next month"
            disabled={
              visibleMonth.getFullYear() === new Date().getFullYear() &&
              visibleMonth.getMonth() === new Date().getMonth()
            }
            className={controlStyles({ variant: "ghost", className: "h-7 w-7 px-0" })}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between">
        <p className="text-[13px] font-medium text-ink">
          {monthFormatter.format(visibleMonth)}
        </p>
        <p className="text-xs tabular-nums text-ink-2">
          {monthActivityCount} active{" "}
          {monthActivityCount === 1 ? "day" : "days"}
        </p>
      </div>

      <div
        role="grid"
        aria-label={`Practice activity for ${monthFormatter.format(visibleMonth)}`}
        className="mt-3 grid grid-cols-7 gap-1"
      >
        {WEEKDAYS.map((weekday) => (
          <span
            key={weekday}
            role="columnheader"
            className="pb-1 text-center text-[10px] font-medium text-ink-2"
          >
            {weekday}
          </span>
        ))}
        {monthDays.map(({ date, isCurrentMonth, isFuture, isActive }) => (
          <span
            key={getPracticeDayKey(date)}
            role="gridcell"
            aria-label={
              isCurrentMonth
                ? `${dayFormatter.format(date)}: ${isActive ? "practiced" : "no practice"}`
                : undefined
            }
            aria-current={getPracticeDayKey(date) === todayKey ? "date" : undefined}
            className={[
              "flex aspect-square items-center justify-center rounded-md text-[11px] tabular-nums",
              isCurrentMonth ? "text-ink-2" : "text-transparent",
              isActive && isCurrentMonth ? "bg-easy/20 font-semibold text-easy" : "",
              getPracticeDayKey(date) === todayKey && !isActive
                ? "ring-1 ring-inset ring-accent"
                : "",
              isFuture ? "opacity-50" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {isCurrentMonth ? date.getDate() : ""}
          </span>
        ))}
      </div>

      <div className="mt-4 border-t border-line pt-3">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-ink-2">Current streak</span>
          <span className="font-semibold tabular-nums text-ink">
            {streak} {streak === 1 ? "day" : "days"}
          </span>
        </div>
        <div
          aria-label="Less to more practice activity"
          className="mt-3 flex items-center justify-end gap-1 text-[10px] text-ink-2"
        >
          <span>Less</span>
          <span className="h-3 w-3 rounded-sm border border-line bg-canvas" />
          <span className="h-3 w-3 rounded-sm bg-easy/20" />
          <span>More</span>
        </div>
      </div>
    </section>
  );
}
