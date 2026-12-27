import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

interface FilterOptionProps {
  type: "radio" | "checkbox";
  checked: boolean;
  label: string;
  onSelect: () => void;
}

/** A selectable row with a visible check mark, so selection is never colour-only. */
export function FilterOption({
  type,
  checked,
  label,
  onSelect,
}: FilterOptionProps) {
  return (
    <button
      type="button"
      role={type}
      aria-checked={checked}
      onClick={onSelect}
      className="focus-ring flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-ink transition-colors hover:bg-hover"
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex h-4 w-4 shrink-0 items-center justify-center border",
          type === "radio" ? "rounded-full" : "rounded-[4px]",
          checked ? "border-ink bg-ink text-canvas" : "border-ink-3/70",
        )}
      >
        {checked &&
          (type === "radio" ? (
            <span className="h-1.5 w-1.5 rounded-full bg-canvas" />
          ) : (
            <Check className="h-3 w-3" strokeWidth={3} />
          ))}
      </span>
      {label}
    </button>
  );
}
