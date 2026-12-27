"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useAuth } from "../hooks/use-auth";

interface OnboardingAccessGuardProps {
  children: ReactNode;
  mode?: "application" | "onboarding";
}

export function OnboardingAccessGuard({
  children,
  mode = "application",
}: OnboardingAccessGuardProps) {
  const router = useRouter();
  const { user, status, refetchUser } = useAuth();

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login");
      return;
    }

    if (status !== "authenticated" || !user) return;

    if (mode === "application" && !user.onboardingCompleted) {
      router.replace("/onboarding");
    } else if (mode === "onboarding" && user.onboardingCompleted) {
      router.replace("/problems");
    }
  }, [mode, router, status, user]);

  if (
    status === "authenticated" &&
    user &&
    (mode === "application"
      ? user.onboardingCompleted
      : !user.onboardingCompleted)
  ) {
    return children;
  }

  if (status === "error") {
    return (
      <div className="mx-auto flex min-h-64 max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-[#6B6B6B]">
          We couldn’t verify your account. Check your connection and try again.
        </p>
        <Button variant="outline" onClick={() => void refetchUser()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div
      className="flex min-h-64 items-center justify-center px-6 text-sm text-[#6B6B6B]"
      role="status"
    >
      Checking your account…
    </div>
  );
}
