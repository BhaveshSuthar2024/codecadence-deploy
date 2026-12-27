import { forwardRef, type InputHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid = false, className, ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        "h-11 w-full rounded-lg border bg-white px-3 text-sm text-[#202020] transition-colors",
        "placeholder:text-[#8A8A8A] focus:outline-none focus:ring-1",
        "disabled:cursor-not-allowed disabled:opacity-60",
        invalid
          ? "border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]"
          : "border-[#E7E5E0] hover:border-[#D3D0C8] focus:border-[#202020] focus:ring-[#202020]",
        className,
      )}
      {...props}
    />
  );
});
