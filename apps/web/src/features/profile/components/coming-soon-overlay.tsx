"use client";
import type { ReactNode, SyntheticEvent } from "react";
import { cn } from "@/lib/utils";

/** Decorative recovered artwork only. Inert + aria-hidden exclude all placeholder data. */
export function ComingSoonOverlay({
  children,
  label,
  className,
  inline = false,
}: {
  children: ReactNode;
  label: string;
  className?: string;
  inline?: boolean;
}) {
  const Tag = inline ? "span" : "div";
  const block = (event: SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <Tag
      data-coming-soon={label}
      className={cn(
        "relative isolate",
        inline ? "inline-grid align-middle" : "block",
        className,
      )}
      onClickCapture={block}
      onKeyDownCapture={block}
    >
      <Tag
        data-unavailable-artwork="true"
        aria-hidden="true"
        inert
        className="pointer-events-none h-full select-none blur-[4px]"
      >
        {children}
      </Tag>
      <span className="absolute inset-0 flex items-center justify-center rounded-[inherit] bg-surface/30 p-1">
        <span
          role="note"
          aria-label={`${label}: Will be available soon`}
          className="rounded-md border border-line bg-surface/95 px-2 py-1 text-center text-[11px] font-medium leading-4 text-ink shadow-sm"
        >
          Will be available soon
        </span>
      </span>
    </Tag>
  );
}
