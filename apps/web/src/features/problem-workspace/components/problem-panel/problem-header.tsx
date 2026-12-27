import { Tag } from "lucide-react";

import { DifficultyLabel } from "@/features/problems/components/difficulty-label";
import { topicTag } from "@/features/problems/constants";
import type { WorkspaceProblem } from "../../types/workspace.types";

export function ProblemHeader({ problem }: { problem: WorkspaceProblem }) {
  return (
    <header className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <h1 className="min-w-0 text-xl font-semibold leading-tight tracking-tight text-ink sm:text-2xl">
          <span className="mr-2 font-medium tabular-nums text-ink-3">
            {problem.id}.
          </span>
          {problem.title}
        </h1>
        {problem.acceptanceRate !== null && (
          <span className="hidden shrink-0 items-center gap-1.5 pt-1 text-xs text-ink-2 sm:inline-flex">
            Acceptance
            <span className="tabular-nums font-semibold text-ink">
              {problem.acceptanceRate.toFixed(1)}%
            </span>
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-7 items-center rounded-full border border-line bg-hover/70 px-2.5 text-xs">
          <DifficultyLabel difficulty={problem.difficulty} className="text-xs" />
        </span>
        {problem.topics.map((topic) => (
          <span
            key={topic}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-hover/40 px-2.5 text-xs text-ink-2"
          >
            <Tag className="h-3 w-3 text-ink-3" aria-hidden="true" />
            {topicTag(topic)}
          </span>
        ))}
        {problem.acceptanceRate !== null && (
          <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-hover/40 px-2.5 text-xs text-ink-2 sm:hidden">
            Acceptance
            <span className="tabular-nums font-semibold text-ink">
              {problem.acceptanceRate.toFixed(1)}%
            </span>
          </span>
        )}
      </div>
    </header>
  );
}
