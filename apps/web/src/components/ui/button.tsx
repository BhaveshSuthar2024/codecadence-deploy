import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "outline";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
}

const variants: Record<ButtonVariant, string> = {
  // Dark text on orange: white on #F28C28 is only ~2.3:1, this is ~7:1.
  primary:
    "border border-transparent bg-[#F28C28] text-[#202020] hover:bg-[#E5801C] active:bg-[#D87514]",
  outline:
    "border border-[#E7E5E0] bg-white text-[#202020] hover:border-[#D3D0C8] hover:bg-[#FAFAF8] active:bg-[#F3F1EC]",
};

/** Button look for any element, e.g. `<Link className={buttonStyles()}>`. */
export function buttonStyles({ variant = "primary", className }: { variant?: ButtonVariant; className?: string } = {}) {
  return cn(
    "inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020] focus-visible:ring-offset-2",
    "disabled:cursor-not-allowed disabled:opacity-60",
    variants[variant],
    className,
  );
}

/** Underlined inline link / text button used for secondary actions. */
export const textLinkClass =
  "rounded text-sm font-medium text-[#202020] underline decoration-[#B5B1A8] underline-offset-4 transition-colors hover:decoration-[#202020] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", loading = false, disabled, className, children, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonStyles({ variant, className })}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      {children}
    </button>
  );
});
