import type { SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";
import { controlStyles } from "./control";

/** Native <select> (accessible and mobile-friendly) with the dashboard control look and a chevron. */
export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative inline-flex">
      <select
        {...props}
        className={cn(
          controlStyles({
            className: "h-8 appearance-none justify-start pr-7 tabular-nums",
          }),
          className,
        )}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-2"
        aria-hidden="true"
      />
    </span>
  );
}
