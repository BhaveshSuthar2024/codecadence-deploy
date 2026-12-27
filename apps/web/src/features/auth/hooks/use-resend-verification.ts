import { useState } from "react";
import { useMutation } from "@tanstack/react-query";

import { RESEND_COOLDOWN_SECONDS, resendVerificationEmail } from "../services/auth-service";
import { useCountdown } from "./use-countdown";

type Phase = "idle" | "sent" | "failed";

/** `sent` and `failed` only ever become true from a real API response. */
export function useResendVerification(email?: string) {
  const { remaining, start } = useCountdown();
  const [phase, setPhase] = useState<Phase>("idle");

  const mutation = useMutation({
    mutationFn: resendVerificationEmail,
    onSuccess: () => {
      setPhase("sent");
      start(RESEND_COOLDOWN_SECONDS);
    },
    onError: () => {
      setPhase("failed");
    },
  });

  function resend() {
    if (!email || mutation.isPending || remaining > 0) return;
    mutation.mutate(email);
  }

  return {
    resend,
    phase,
    isPending: mutation.isPending,
    cooldown: remaining,
    canResend: Boolean(email),
  };
}
