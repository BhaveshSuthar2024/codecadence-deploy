import { forwardRef } from "react";
import { AlertCircle, Check, Info, Loader2, X } from "lucide-react";

import { Input, type InputProps } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { UsernameStatus } from "../types/auth";
import { FieldError } from "./field-error";

export const UsernameInput = forwardRef<HTMLInputElement, Omit<InputProps, "type">>(function UsernameInput(
  { className, ...props },
  ref,
) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-[#6B6B6B]" aria-hidden="true">
        @
      </span>
      <Input
        ref={ref}
        type="text"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        className={cn("pl-7", className)}
        {...props}
      />
    </div>
  );
});

const HELPER = "Public on your profile and leaderboards. 3–20 letters, numbers or underscores.";

interface UsernameMessageProps {
  id: string;
  status: UsernameStatus;
  username: string;
  error?: string;
}

/** One line under the input: validation error first, then availability state, then the helper. */
export function UsernameMessage({ id, status, username, error }: UsernameMessageProps) {
  const name = `@${username.trim().toLowerCase()}`;

  let body: React.ReactNode;
  if (error) {
    body = <FieldError message={error} />;
  } else {
    switch (status) {
      case "checking":
        body = <StatusLine icon={<Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />} text="Checking availability…" />;
        break;
      case "available":
        body = <StatusLine tone="success" icon={<Check className="h-4 w-4" />} text={`${name} is available`} />;
        break;
      case "taken":
        body = <StatusLine tone="error" icon={<X className="h-4 w-4" />} text={`${name} is already taken`} />;
        break;
      case "error":
        body = (
          <StatusLine
            tone="error"
            icon={<AlertCircle className="h-4 w-4" />}
            text="We couldn’t check availability. We’ll confirm it when you create your account."
          />
        );
        break;
      case "unchecked":
        body = (
          <StatusLine
            icon={<Info className="h-4 w-4" />}
            text="Format looks good. Availability is confirmed when you create your account."
          />
        );
        break;
      default:
        body = <p className="mt-1.5 text-sm text-[#6B6B6B]">{HELPER}</p>;
    }
  }

  return (
    <div id={id} aria-live="polite">
      {body}
    </div>
  );
}

function StatusLine({
  icon,
  text,
  tone = "neutral",
}: {
  icon: React.ReactNode;
  text: string;
  tone?: "neutral" | "success" | "error";
}) {
  const color = tone === "success" ? "text-[#15803D]" : tone === "error" ? "text-[#DC2626]" : "text-[#6B6B6B]";
  return (
    <p className={cn("mt-1.5 flex items-start gap-1.5 text-sm", color)}>
      <span className="mt-0.5 shrink-0" aria-hidden="true">
        {icon}
      </span>
      <span>{text}</span>
    </p>
  );
}
