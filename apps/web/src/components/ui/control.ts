import { cn } from "@/lib/utils";

type ControlVariant = "outline" | "ghost" | "solid";

const variants: Record<ControlVariant, string> = {
  outline: "border border-line bg-surface text-ink hover:bg-hover",
  ghost: "border border-transparent text-ink-2 hover:bg-hover hover:text-ink",
  solid: "border border-ink bg-ink text-canvas hover:opacity-90",
};

/** Compact, token-based control look for the dashboard (buttons, links styled as buttons). */
export function controlStyles({ variant = "outline", className }: { variant?: ControlVariant; className?: string } = {}) {
  return cn(
    "focus-ring inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors duration-150",
    "disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
    variants[variant],
    className,
  );
}