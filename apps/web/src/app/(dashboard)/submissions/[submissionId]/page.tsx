import type { Metadata } from "next";
import { OnboardingAccessGuard } from "@/features/auth/components/onboarding-access-guard";
import { SubmissionDetailPage } from "@/features/problem-workspace/components/submissions/submission-detail-page";
export const metadata: Metadata = {
  title: "Submission details | CodeCadence",
  robots: { index: false, follow: false },
};
export default async function SubmissionRoute({
  params,
}: {
  params: Promise<{ submissionId: string }>;
}) {
  const { submissionId } = await params;
  return (
    <OnboardingAccessGuard>
      <SubmissionDetailPage id={submissionId} />
    </OnboardingAccessGuard>
  );
}
