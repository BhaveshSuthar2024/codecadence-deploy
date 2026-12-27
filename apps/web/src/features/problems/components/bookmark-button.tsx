import { Bookmark } from "lucide-react";

import { cn } from "@/lib/utils";

interface BookmarkButtonProps {
  title: string;
  isBookmarked: boolean;
  onToggle: () => void;
}

export function BookmarkButton({ title, isBookmarked, onToggle }: BookmarkButtonProps) {
  const label = isBookmarked ? `Remove bookmark from ${title}` : `Bookmark ${title}`;

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation(); // don't trigger row navigation
        onToggle();
      }}
      aria-pressed={isBookmarked}
      aria-label={label}
      title={isBookmarked ? "Remove bookmark" : "Bookmark"}
      className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-2 transition-colors duration-150 hover:bg-active hover:text-ink"
    >
      <Bookmark className={cn("h-4 w-4", isBookmarked && "fill-accent text-accent")} aria-hidden="true" />
    </button>
  );
}