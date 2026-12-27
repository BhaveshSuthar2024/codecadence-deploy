"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";

import { buttonStyles, textLinkClass } from "@/components/ui/button";
import { ApiError } from "@/lib/api/api-error";
import { useVerifyEmail } from "../hooks/use-verify-email";
import { useResendVerification } from "../hooks/use-resend-verification";
import { getEmailProviderUrl } from "../lib/email-provider";
import type { VerificationLinkStatus } from "../types/auth";
import { AuthResult } from "./auth-result";

interface VerificationStatusProps {
  status: VerificationLinkStatus;
  email?: string;
  token?: string;
  /** True when arriving straight after a (future) successful registration. */
  fromRegister?: boolean;
}

function EnvelopeIllustration() {
  return (
    <svg viewBox="0 0 120 88" className="mx-auto h-20 w-auto sm:mx-0" role="img" aria-label="An envelope with a verification link">
      <rect x="10" y="18" width="100" height="62" rx="8" fill="#FFFFFF" stroke="#E0D6C4" strokeWidth="2" />
      <path d="M12 24 L60 56 L108 24" fill="none" stroke="#E0D6C4" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="94" cy="22" r="14" fill="#F28C28" />
      <path d="M87 22 l5 5 l9 -10" fill="none" stroke="#202020" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const BackToSignIn = (
  <p className="text-center text-sm sm:text-left">
    <Link href="/login" className={textLinkClass}>
      Back to sign in
    </Link>
  </p>
);

export function VerificationStatus({
  status,
  email,
  token,
  fromRegister = false,
}: VerificationStatusProps) {
  const router = useRouter();
  const verification = useVerifyEmail();
  const { mutate: verify } = verification;
  const submittedToken = useRef<string | null>(null);
  const { resend, phase, isPending, cooldown, canResend } = useResendVerification(email);

  useEffect(() => {
    if (!token || submittedToken.current === token) return;

    submittedToken.current = token;
    verify(token, {
      onSuccess: () => router.replace("/verify-email?status=verified"),
    });
  }, [router, token, verify]);

  const resendLabel = isPending ? "Sending…" : cooldown > 0 ? `Resend in ${cooldown}s` : "Resend verification email";
  const resendAction = { label: resendLabel, onClick: resend, loading: isPending, disabled: cooldown > 0 };
  const providerUrl = getEmailProviderUrl(email);

  if (token && !verification.isSuccess && !verification.isError) {
    return (
      <AuthResult
        variant="info"
        title="Verifying your email…"
        description="Please wait while we confirm your email address."
      />
    );
  }

  if (
    token &&
    verification.isError &&
    !(verification.error instanceof ApiError && verification.error.status === 400)
  ) {
    return (
      <AuthResult
        variant="error"
        title="Unable to verify your email"
        description="We couldn’t complete the verification right now. Check your connection and try again."
        primaryAction={{
          label: verification.isPending ? "Trying again…" : "Try again",
          onClick: () => verify(token, {
            onSuccess: () => router.replace("/verify-email?status=verified"),
          }),
          loading: verification.isPending,
          disabled: verification.isPending,
        }}
        secondaryAction={{ label: "Back to sign in", href: "/login" }}
      />
    );
  }

  if (token && verification.isError && verification.error instanceof ApiError && verification.error.status === 400) {
    status = "invalid";
  } else if (token && verification.isSuccess) {
    status = "verified";
  }

  // ---- results of an actual resend request (only reachable from a real API response)
  if (phase === "sent") {
    return (
      <AuthResult
        focusOnMount
        variant="success"
        title="Check your inbox"
        description="If this address has an account that needs verification, a new link will be sent. Check your inbox."
        primaryAction={canResend ? resendAction : undefined}
        footer={BackToSignIn}
      />
    );
  }

  if (phase === "failed") {
    return (
      <AuthResult
        focusOnMount
        variant="error"
        title="Unable to resend email"
        description="Something went wrong while sending your verification email. Please try again."
        primaryAction={{ label: isPending ? "Sending…" : "Try again", onClick: resend, loading: isPending }}
        footer={BackToSignIn}
      />
    );
  }

  // ---- link outcomes (set by the backend redirect via ?status=)
  if (status === "verified") {
    return (
      <AuthResult
        variant="success"
        title="Email verified!"
        description="Your email address is now verified. You’re ready to continue your CodeCadence journey."
        primaryAction={{ label: "Continue to CodeCadence", href: "/onboarding" }}
      />
    );
  }

  if (status === "already-verified") {
    return (
      <AuthResult
        variant="info"
        title="You’re already verified"
        description="Your email address has already been verified. You can continue to your account."
        primaryAction={{ label: "Continue", href: "/login" }}
      />
    );
  }

  if (status === "expired" || status === "invalid") {
    const expired = status === "expired";
    // Without a known address a new link can't be requested from here, so send people to sign in.
    const primary = canResend
      ? { ...resendAction, label: isPending ? "Sending…" : cooldown > 0 ? resendLabel : expired ? "Send a new verification link" : "Request new link" }
      : { label: expired ? "Send a new verification link" : "Request new link", href: "/login" };

    return (
      <AuthResult
        variant="warning"
        title={expired ? "Verification link expired" : "Invalid verification link"}
        description={
          expired
            ? "This verification link is no longer valid. Request a new link to verify your email."
            : "This link may be invalid, expired, or already used. Please request a new verification email."
        }
        primaryAction={primary}
        secondaryAction={{ label: "Back to sign in", href: "/login" }}
      />
    );
  }

  // ---- waiting for verification
  const emailText = email ? <strong className="break-all font-semibold text-[#202020]">{email}</strong> : "your email address";

  return (
    <AuthResult
      variant="info"
      visual={<EnvelopeIllustration />}
      title={fromRegister ? "One last step!" : "Check your inbox"}
      description={
        fromRegister ? (
          "Your account is ready. Verify your email address to start your CodeCadence journey."
        ) : (
          <>
            We’ve sent a verification link to {emailText}. Verify your email to activate your CodeCadence account.
          </>
        )
      }
      primaryAction={canResend ? resendAction : undefined}
      secondaryAction={{ label: "Change email address", href: "/register" }}
      footer={BackToSignIn}
    >
      {fromRegister && (
        <div className="rounded-lg border border-[#E7E5E0] bg-[#FAFAF8] px-4 py-3 text-left text-sm">
          <p className="font-semibold text-[#202020]">Check your inbox</p>
          <p className="mt-0.5 text-[#6B6B6B]">We’ve sent a verification link to {emailText}.</p>
        </div>
      )}
      {providerUrl && (
        <a
          href={providerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonStyles({ variant: "outline", className: "w-full" })}
        >
          Open email
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
      {!canResend && (
        <p className="text-sm text-[#6B6B6B]">
          Can’t find it? Check your spam folder, or change your email address and sign up again.
        </p>
      )}
    </AuthResult>
  );
}
