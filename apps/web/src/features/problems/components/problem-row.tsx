"use client";

import type { MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { recordPracticeDay } from "@/features/app-shell/hooks/use-practice-activity";

import { topicTag } from "../constants";
import type { Problem } from "../types/problem.types";
import { BookmarkButton } from "./bookmark-button";
import { DifficultyLabel } from "./difficulty-label";
import { ProblemStatusIcon } from "./problem-status";

interface ProblemItemProps {
  problem: Problem;
  onToggleBookmark: (problem: Problem) => void;
}

// Detail page lands with the problem workspace; the route shape is fixed here.
const problemHref = (problem: Problem) => `/problems/${problem.slug}`;
const tags = (problem: Problem) => problem.topics.map(topicTag).join(" · ");

/** Desktop table row. The whole row navigates; the title is the real, keyboard-focusable link. */
export function ProblemRow({ problem, onToggleBookmark }: ProblemItemProps) {
  const router = useRouter();
  const href = problemHref(problem);

  function handleClick(event: MouseEvent<HTMLTableRowElement>) {
    if ((event.target as HTMLElement).closest("a, button")) return;
    recordPracticeDay();
    router.push(href);
  }

  return (
    <tr
      onClick={handleClick}
      className="group cursor-pointer border-b border-line transition-colors duration-150 last:border-b-0 hover:bg-hover"
    >
      <td className="w-24 py-3 pl-4">
        <ProblemStatusIcon status={problem.status} />
      </td>
      <td className="py-3 pr-4">
        <Link
          href={href}
          prefetch={false}
          onClick={recordPracticeDay}
          className="focus-ring -mx-1 rounded px-1 text-sm font-medium text-ink hover:underline"
        >
          <span className="mr-1.5 font-normal tabular-nums text-ink-2">
            #{problem.problemNumber}
          </span>
          {problem.title}
        </Link>
        <p className="mt-1 text-xs text-ink-2">{tags(problem)}</p>
      </td>
      <td className="w-28 py-3 pr-4 text-[13px] tabular-nums text-ink-2">
        {problem.acceptanceRate === null
          ? "—"
          : `${problem.acceptanceRate.toFixed(1)}%`}
      </td>
      <td className="w-28 py-3 pr-4">
        <DifficultyLabel difficulty={problem.difficulty} />
      </td>
      <td className="w-14 py-3 pr-3 text-right">
        <BookmarkButton
          title={problem.title}
          isBookmarked={problem.isBookmarked}
          onToggle={() => onToggleBookmark(problem)}
        />
      </td>
    </tr>
  );
}

/** Mobile list item: title, difficulty and status stay visible; acceptance moves into the metadata line. */
export function ProblemListItem({
  problem,
  onToggleBookmark,
}: ProblemItemProps) {
  return (
    <li className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-b-0">
      <div className="pt-0.5">
        <ProblemStatusIcon status={problem.status} />
      </div>
      <div className="min-w-0 flex-1">
        <Link
          href={problemHref(problem)}
          prefetch={false}
          onClick={recordPracticeDay}
          className="focus-ring block rounded text-sm font-medium text-ink"
        >
          <span className="mr-1.5 font-normal tabular-nums text-ink-2">
            #{problem.problemNumber}
          </span>
          {problem.title}
        </Link>
        <p className="mt-1 text-xs text-ink-2">{tags(problem)}</p>
        <p className="mt-1.5 flex items-center gap-2 text-xs text-ink-2">
          <DifficultyLabel
            difficulty={problem.difficulty}
            className="text-xs"
          />
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {problem.acceptanceRate === null
              ? "No submissions"
              : `${problem.acceptanceRate.toFixed(1)}% acceptance`}
          </span>
        </p>
      </div>
      <BookmarkButton
        title={problem.title}
        isBookmarked={problem.isBookmarked}
        onToggle={() => onToggleBookmark(problem)}
      />
    </li>
  );
}
