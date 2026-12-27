"use client";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { SubmissionDetail } from "./submission-detail";
export function SubmissionDetailPage({ id }: { id: string }) {
  const { user, status } = useAuth();
  if (status !== "authenticated" || !user?.onboardingCompleted)
    return (
      <p role="status" className="p-6 text-sm text-ink-2">
        Verifying your account…
      </p>
    );
  return (
    <div className="mx-auto w-full max-w-6xl px-3 py-5 sm:px-5 sm:py-6">
      <h1 className="mb-4 text-xl font-semibold tracking-tight">
        Submission details
      </h1>
      <SubmissionDetail
        key={`${user.id}:${id}`}
        userId={user.id}
        id={id}
        context="page"
        ownerName={
          user.profile.displayName ?? user.profile.username ?? undefined
        }
      />
    </div>
  );
}
