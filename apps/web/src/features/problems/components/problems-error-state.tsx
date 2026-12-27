import { AlertCircle } from "lucide-react";

import { controlStyles } from "@/components/ui/control";

/** Deliberately generic: never shows server details. */
export function ProblemsErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center px-6 py-16 text-center"
    >
      <AlertCircle className="h-6 w-6 text-hard" aria-hidden="true" />
      <h3 className="mt-3 text-sm font-semibold text-ink">
        Couldn’t load problems
      </h3>
      <p className="mt-1 max-w-sm text-[13px] text-ink-2">
        Something went wrong on our side. Please try again.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className={controlStyles({ className: "mt-4" })}
      >
        Try again
      </button>
    </div>
  );
}
