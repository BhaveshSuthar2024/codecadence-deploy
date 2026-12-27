import type { Problem } from "../types/problem.types";
import { ProblemListItem, ProblemRow } from "./problem-row";

interface ProblemsTableProps {
  problems: Problem[];
  onToggleBookmark: (problem: Problem) => void;
}

const headerCell = "py-2.5 text-left text-[11px] font-medium uppercase tracking-wider text-ink-2";

export function ProblemsTable({ problems, onToggleBookmark }: ProblemsTableProps) {
  return (
    <>
      <table className="hidden w-full border-collapse md:table">
        <caption className="sr-only">Problems</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={`${headerCell} w-24 pl-4`}>
              Status
            </th>
            <th scope="col" className={`${headerCell} pr-4`}>
              Problem
            </th>
            <th scope="col" className={`${headerCell} w-28 pr-4`}>
              Acceptance
            </th>
            <th scope="col" className={`${headerCell} w-28 pr-4`}>
              Difficulty
            </th>
            <th scope="col" className={`${headerCell} w-14 pr-3 text-right`}>
              <span className="sr-only">Bookmark</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {problems.map((problem) => (
            <ProblemRow key={problem.id} problem={problem} onToggleBookmark={onToggleBookmark} />
          ))}
        </tbody>
      </table>

      <ul className="md:hidden" aria-label="Problems">
        {problems.map((problem) => (
          <ProblemListItem key={problem.id} problem={problem} onToggleBookmark={onToggleBookmark} />
        ))}
      </ul>
    </>
  );
}