"use client";

import { useEffect, useState } from "react";

const STORAGE_KEY = "cc-practice-days";
const CHANGE_EVENT = "cc-practice-activity-change";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function getPracticeDayKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function readPracticeDays() {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter(
          (day): day is string =>
            typeof day === "string" && DATE_PATTERN.test(day),
        )
      : [];
  } catch {
    return [];
  }
}

/** Records a day when the user starts a problem from the problem list. */
export function recordPracticeDay() {
  const days = new Set(readPracticeDays());
  days.add(getPracticeDayKey(new Date()));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...days]));
  } catch {
    // Keep practice navigation usable when browser storage is unavailable.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function getCurrentPracticeStreak(days: readonly string[], today = new Date()) {
  const activeDays = new Set(days);
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!activeDays.has(getPracticeDayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let streak = 0;
  while (activeDays.has(getPracticeDayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function usePracticeActivity() {
  const [days, setDays] = useState<string[]>([]);

  useEffect(() => {
    const refresh = () => setDays(readPracticeDays());
    refresh();
    window.addEventListener(CHANGE_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(CHANGE_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  return days;
}
