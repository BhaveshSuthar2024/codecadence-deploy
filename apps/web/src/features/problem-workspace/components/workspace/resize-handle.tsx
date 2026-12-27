import { Separator } from "react-resizable-panels";

import { cn } from "@/lib/utils";

interface ResizeHandleProps {
  /** "x": dragged left/right (sits between side-by-side panels). "y": dragged up/down. */
  axis: "x" | "y";
  label: string;
}

/**
 * Subtle gutter with a bar that appears on hover, focus and drag.
 * The library supplies role="separator", keyboard resizing (arrow keys) and the data-separator state.
 */
export function ResizeHandle({ axis, label }: ResizeHandleProps) {
  return (
    <Separator
      aria-label={label}
      className={cn(
        "group relative flex shrink-0 items-center justify-center focus-visible:outline-none",
        axis === "x" ? "w-2" : "h-2",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "rounded-full bg-transparent transition-colors duration-150 motion-reduce:transition-none",
          "group-data-[separator=hover]:bg-ink-3/60 group-data-[separator=active]:bg-accent group-focus-visible:bg-accent",
          axis === "x" ? "h-8 w-[3px] group-data-[separator=active]:h-full group-focus-visible:h-12" : "h-[3px] w-8 group-data-[separator=active]:w-full group-focus-visible:w-12",
        )}
      />
    </Separator>
  );
}