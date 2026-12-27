"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Info } from "lucide-react";

import { Select } from "@/components/ui/select";
import { ProfilePanel } from "./profile-primitives";
import type { ContributionDay } from "../types/profile.types";
import { activitySummary, contributionLevel } from "../utils/profile-utils";

/** "current" = the trailing 366 days ending today (can span two calendar years). */
export type HeatmapPeriod = "current" | number;

const LEVEL_CLASSES = [
  "bg-hover",
  "bg-easy/30",
  "bg-easy/55",
  "bg-easy/80",
  "bg-easy",
];

// Cells are sized from the available width so the grid fills the panel,
// but are clamped so they never balloon on very wide screens.
const CELL_GAP_PX = 3;
const MONTH_GAP_PX = 10;
const MIN_CELL_PX = 10;
const MAX_CELL_PX = 18;

type Cell = Pick<
  ContributionDay,
  "date" | "acceptedSubmissions" | "eligibleSubmissions"
>;

interface MonthBlock {
  key: string;
  label: string;
  /** Empty cells before the 1st of the month so it starts on the right weekday (Sunday = 0). */
  leading: number;
  days: Cell[];
  columns: number;
  /** 1-based grid column where this block starts. */
  startColumn: number;
}

const monthFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  timeZone: "UTC",
});
const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "long",
  timeZone: "UTC",
});
const shortDateFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const toUtc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Groups days into calendar months. Missing dates inside the range are shown as empty days. */
export function buildMonthBlocks(days: ContributionDay[]): MonthBlock[] {
  if (days.length === 0) return [];

  const byDate = new Map<string, Cell>(days.map((day) => [day.date, day]));
  const sorted = [...byDate.keys()].sort();
  const end = toUtc(sorted[sorted.length - 1]);

  const blocks: MonthBlock[] = [];
  let nextColumn = 1;

  for (
    const cursor = toUtc(sorted[0]);
    cursor <= end;
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  ) {
    const iso = cursor.toISOString().slice(0, 10);
    const key = iso.slice(0, 7);
    let block = blocks[blocks.length - 1];

    if (!block || block.key !== key) {
      if (block) nextColumn += 1; // separator track between months
      block = {
        key,
        label: monthFormat.format(cursor),
        leading: cursor.getUTCDay(),
        days: [],
        columns: 0,
        startColumn: nextColumn,
      };
      blocks.push(block);
    }

    block.days.push(
      byDate.get(iso) ?? {
        date: iso,
        acceptedSubmissions: 0,
        eligibleSubmissions: 0,
      },
    );
    const columns = Math.ceil((block.leading + block.days.length) / 7);
    nextColumn += columns - block.columns;
    block.columns = columns;
  }

  return blocks;
}

interface Tooltip {
  day: Cell;
  x: number;
  y: number;
}

export function ProfileHeatmap({
  period,
  periods,
  days,
  currentStreak,
  longestStreak,
  totalActiveDays,
  timezone,
  onPeriodChange,
}: {
  period: HeatmapPeriod;
  periods: HeatmapPeriod[];
  days: ContributionDay[];
  currentStreak: number;
  longestStreak: number;
  totalActiveDays: number;
  timezone: string;
  onPeriodChange: (period: HeatmapPeriod) => void;
}) {
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const blocks = useMemo(() => buildMonthBlocks(days), [days]);
  const summary = useMemo(() => activitySummary(days), [days]);

  const cellPx = useMemo(() => {
    const columns = blocks.reduce((sum, block) => sum + block.columns, 0);
    if (!columns || !width) return 12;
    const separators = Math.max(blocks.length - 1, 0);
    const tracks = columns + separators;
    const fixed = separators * MONTH_GAP_PX + (tracks - 1) * CELL_GAP_PX;
    const raw = Math.floor((width - fixed) / columns);
    return Math.min(Math.max(raw, MIN_CELL_PX), MAX_CELL_PX);
  }, [blocks, width]);

  const gridTemplateColumns = useMemo(
    () =>
      blocks
        .map((block) => `repeat(${block.columns}, ${cellPx}px)`)
        .join(` ${MONTH_GAP_PX}px `),
    [blocks, cellPx],
  );

  function show(day: Cell, element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    setTooltip({
      day,
      x: Math.max(
        140,
        Math.min(window.innerWidth - 140, rect.left + rect.width / 2),
      ),
      y: rect.top,
    });
  }

  const periodLabel = (value: HeatmapPeriod) =>
    value === "current" ? "Latest 366 days" : String(value);

  return (
    <ProfilePanel className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="flex items-center gap-1.5 text-[13px] text-ink-2">
          <strong className="text-base font-semibold tabular-nums text-ink">
            {summary.submissions.toLocaleString()}
          </strong>
          submissions in {period === "current" ? "the last 366 days" : period}
          <span
            role="img"
            aria-label="Eligible submissions and accepted submissions each day."
            title="Eligible submissions and accepted submissions each day."
            className="inline-flex text-ink-3"
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-2">
          <span>
            Active days (all time):{" "}
            <strong className="font-semibold tabular-nums text-ink">
              {totalActiveDays}
            </strong>
          </span>
          {
            <span>
              Current streak:{" "}
              <strong className="font-semibold tabular-nums text-ink">
                {currentStreak}
              </strong>
            </span>
          }
          <span>
            Max streak:{" "}
            <strong className="font-semibold tabular-nums text-ink">
              {longestStreak}
            </strong>
          </span>
          <label className="flex items-center">
            <span className="sr-only">Contribution calendar period</span>
            <Select
              aria-label="Contribution calendar period"
              value={String(period)}
              onChange={(event) =>
                onPeriodChange(
                  event.target.value === "current"
                    ? "current"
                    : Number(event.target.value),
                )
              }
              className="h-8 pr-8 text-xs"
            >
              {periods.map((value) => (
                <option key={String(value)} value={String(value)}>
                  {periodLabel(value)}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </div>

      <p className="mt-2 text-xs text-ink-3">
        {timezone} · {summary.accepted.toLocaleString()} accepted in this period
      </p>
      {summary.submissions === 0 && (
        <p className="mt-2 text-xs text-ink-2">
          No submissions in this period.
        </p>
      )}

      <div ref={wrapRef} className="mt-4 overflow-x-auto pb-1">
        {blocks.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-ink-2">
            No activity recorded for {periodLabel(period).toLowerCase()}.
          </p>
        ) : (
          <div
            role="group"
            aria-label={`Coding activity calendar, ${periodLabel(period)}`}
            className="mx-auto grid w-max"
            style={{
              gridTemplateColumns,
              gridTemplateRows: `repeat(7, ${cellPx}px) auto`,
              columnGap: CELL_GAP_PX,
              rowGap: CELL_GAP_PX,
            }}
            onMouseLeave={() => setTooltip(null)}
          >
            {blocks.map((block) => (
              <MonthCells
                key={block.key}
                block={block}
                onShow={show}
                onHide={() => setTooltip(null)}
              />
            ))}
            {blocks.map((block) => (
              <span
                key={`${block.key}-label`}
                aria-hidden="true"
                className="mt-1 text-center text-[11px] text-ink-2"
                style={{
                  gridColumn: `${block.startColumn} / span ${block.columns}`,
                  gridRow: 8,
                }}
              >
                {block.label}
              </span>
            ))}
          </div>
        )}
      </div>

      <div
        className="mt-2 flex items-center justify-end gap-1.5 text-[11px] text-ink-3"
        aria-hidden="true"
      >
        <span>Less</span>
        {LEVEL_CLASSES.map((cls) => (
          <span key={cls} className={`h-2.5 w-2.5 rounded-[2px] ${cls}`} />
        ))}
        <span>More</span>
      </div>

      {tooltip && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 max-w-[calc(100vw-2rem)] rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink shadow-sm"
          style={{
            left: tooltip.x,
            top: tooltip.y - 8,
            transform: "translate(-50%, -100%)",
          }}
        >
          <strong className="font-semibold tabular-nums">
            {tooltip.day.eligibleSubmissions}
          </strong>{" "}
          {tooltip.day.eligibleSubmissions === 1 ? "submission" : "submissions"}{" "}
          on {shortDateFormat.format(toUtc(tooltip.day.date))}
          <span className="text-ink-2">
            {" "}
            · {tooltip.day.acceptedSubmissions} accepted
          </span>
        </div>
      )}
    </ProfilePanel>
  );
}

function MonthCells({
  block,
  onShow,
  onHide,
}: {
  block: MonthBlock;
  onShow: (day: Cell, element: HTMLElement) => void;
  onHide: () => void;
}) {
  return (
    <>
      {block.days.map((day, index) => {
        const position = block.leading + index;
        return (
          <button
            key={day.date}
            type="button"
            aria-label={dayLabel(day)}
            onMouseEnter={(event) => onShow(day, event.currentTarget)}
            onFocus={(event) => onShow(day, event.currentTarget)}
            onBlur={onHide}
            className={`h-full w-full rounded-[3px] outline-none transition-colors hover:ring-1 hover:ring-ink focus-visible:ring-2 focus-visible:ring-ink ${LEVEL_CLASSES[contributionLevel(day.eligibleSubmissions)]}`}
            style={{
              gridColumn: block.startColumn + Math.floor(position / 7),
              gridRow: (position % 7) + 1,
            }}
          />
        );
      })}
    </>
  );
}

function dayLabel(day: Cell) {
  const date = dateFormat.format(toUtc(day.date));
  return `${date}: ${day.eligibleSubmissions} submissions, ${day.acceptedSubmissions} accepted.`;
}
