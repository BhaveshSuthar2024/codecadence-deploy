"use client";

import { useState } from "react";
import Link from "next/link";
import { GoogleLogin } from "@react-oauth/google";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

import { Checkbox } from "@/components/ui/checkbox";
import { useGoogleLogin } from "../hooks/use-google-login";

interface SocialLoginProps {
  requireTermsAcceptance?: boolean;
}

export function SocialLogin({
  requireTermsAcceptance = true,
}: SocialLoginProps) {
  const router = useRouter();
  const [acceptTerms, setAcceptTerms] = useState(true);
  const googleLoginMutation = useGoogleLogin();

  async function handleGoogleSuccess(credentialResponse: {
    credential?: string;
  }) {
    if (googleLoginMutation.isPending) return;

    const idToken = credentialResponse.credential;

    if (!idToken) {
      toast.error("Google authentication failed.");
      return;
    }

    try {
      const result = await googleLoginMutation.mutateAsync({
        idToken,
        ...(requireTermsAcceptance ? { acceptTerms } : {}),
      });

      toast.success(result.message);
      router.replace(
        result.user.onboardingCompleted ? "/problems" : "/onboarding",
      );
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Google authentication failed.",
      );
    }
  }

  return (
    <div className="space-y-4">
      {requireTermsAcceptance && (
        <label className="flex items-start gap-2.5 text-sm leading-snug text-[#202020]">
          <Checkbox
            className="mt-0.5 shrink-0"
            checked={acceptTerms}
            onChange={(event) => setAcceptTerms(event.currentTarget.checked)}
          />
          <span>
            For a new Google account, I agree to the{" "}
            <Link
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              Privacy Policy
            </Link>
            .
          </span>
        </label>
      )}
      <div className="flex w-full justify-center">
        <GoogleLogin
          onSuccess={handleGoogleSuccess}
          onError={() => {
            toast.error("Google sign-in was unsuccessful.");
          }}
          text="continue_with"
          shape="rectangular"
          size="large"
          width="350"
        />
      </div>
    </div>
  );
}
