"use client";

import { AuthResult } from "@/features/auth/components/auth-result";

/** Catches unexpected errors in any auth route. Deliberately shows nothing about the error itself. */
export default function AuthError({ reset }: { reset: () => void }) {
  return (
    <AuthResult
      focusOnMount
      variant="error"
      title="Something went wrong"
      description="We couldn’t complete your request. Please try again."
      primaryAction={{ label: "Try again", onClick: reset }}
      secondaryAction={{ label: "Back to sign in", href: "/login" }}
    />
  );
}
