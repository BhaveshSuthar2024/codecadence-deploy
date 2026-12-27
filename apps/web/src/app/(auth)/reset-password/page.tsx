import type { Metadata } from "next";

import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";
import { isPlausibleToken } from "@/features/auth/lib/token";
import type { ResetLinkStatus } from "@/features/auth/types/auth";

export const metadata: Metadata = {
  title: "Reset your password | CodeCadence",
  robots: { index: false },
  referrer: "no-referrer", // keep the reset token out of Referer headers
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ResetPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const token = first(params.token);
  const rawStatus = first(params.status);

  const initialStatus: ResetLinkStatus | undefined =
    rawStatus === "expired" || rawStatus === "invalid"
      ? rawStatus
      : isPlausibleToken(token)
        ? undefined
        : "invalid";

  // The token is only handed to the client when the form will actually use it.
  return <ResetPasswordForm token={initialStatus ? undefined : token} initialStatus={initialStatus} />;
}
