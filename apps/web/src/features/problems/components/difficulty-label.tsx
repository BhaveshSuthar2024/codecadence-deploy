import { cn } from "@/lib/utils";
import { DIFFICULTY_LABELS } from "../constants";
import type { Difficulty } from "../types/problem.types";

const tone: Record<Difficulty, string> = {
  beginner: "text-easy",
  easy: "text-easy",
  medium: "text-medium",
  hard: "text-hard",
};

/** Always text; colour only reinforces it. */
export function DifficultyLabel({
  difficulty,
  className,
}: {
  difficulty: Difficulty;
  className?: string;
}) {
  return (
    <span
      className={cn("text-[13px] font-medium", tone[difficulty], className)}
    >
      {DIFFICULTY_LABELS[difficulty]}
    </span>
  );
}
