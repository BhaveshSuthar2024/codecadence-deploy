import type { Metadata } from "next";
import { z } from "zod";

import { VerificationStatus } from "@/features/auth/components/verification-status";
import type { VerificationLinkStatus } from "@/features/auth/types/auth";

export const metadata: Metadata = {
  title: "Verify your email | CodeCadence",
  robots: { index: false },
  referrer: "no-referrer",
};

const STATUSES: readonly VerificationLinkStatus[] = ["pending", "verified", "already-verified", "expired", "invalid"];

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function VerifyEmailPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;

  const rawStatus = first(params.status);
  const status = STATUSES.find((item) => item === rawStatus) ?? "pending";

  // The email is display-only and must look like an email, otherwise it is ignored.
  const parsedEmail = z.string().trim().email().safeParse(first(params.email));
  const email = parsedEmail.success ? parsedEmail.data : undefined;

  return (
    <VerificationStatus
      status={status}
      email={email}
      token={first(params.token)}
      fromRegister={first(params.from) === "register"}
    />
  );
}
