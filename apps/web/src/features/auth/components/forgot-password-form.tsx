"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";

import { Button, textLinkClass } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { forgotPasswordSchema, type ForgotPasswordValues } from "../schemas/forgot-password-schema";
import { requestPasswordReset } from "../services/auth-service";
import { AuthHeader } from "./auth-header";
import { AuthNotice } from "./auth-notice";
import { AuthResult } from "./auth-result";
import { FieldError } from "./field-error";

export function ForgotPasswordForm() {
  const [notice, setNotice] = useState<{ variant: "info" | "error"; message: string } | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    mode: "onTouched",
    defaultValues: { email: "" },
  });

  const mutation = useMutation({
    mutationFn: requestPasswordReset,
    onSuccess: (_data, email) => setSubmittedEmail(email),
    onError: () => {
      setNotice({ variant: "error", message: "We couldn’t send the request. Please try again." });
    },
  });

  // Only reachable after the API confirms the request. The wording never says whether an account exists.
  if (submittedEmail) {
    return (
      <AuthResult
        focusOnMount
        variant="info"
        title="Check your email"
        description={
          <>
            If an account matches <strong className="break-all font-semibold text-[#202020]">{submittedEmail}</strong>, we’ve sent
            instructions for resetting your password.
          </>
        }
        primaryAction={{ label: "Back to sign in", href: "/login" }}
        secondaryAction={{
          label: "Use a different email",
          onClick: () => {
            setSubmittedEmail(null);
            setNotice(null);
            mutation.reset();
          },
        }}
      />
    );
  }

  return (
    <>
      <AuthHeader
        title="Forgot your password?"
        description="No worries. Enter the email address associated with your account and we’ll help you get back in."
      />

      <form
        noValidate
        className="space-y-5"
        onSubmit={handleSubmit((values) => {
          setNotice(null);
          mutation.mutate(values.email);
        })}
      >
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-[#202020]">
            Email address
          </label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            invalid={!!errors.email}
            aria-describedby={errors.email ? "email-error" : undefined}
            {...register("email")}
          />
          <FieldError id="email-error" message={errors.email?.message} />
        </div>

        <Button type="submit" className="w-full" loading={mutation.isPending}>
          {mutation.isPending ? "Sending…" : "Send reset link"}
        </Button>

        <div role="status" aria-live="polite" className="empty:hidden">
          {notice && <AuthNotice variant={notice.variant}>{notice.message}</AuthNotice>}
        </div>

        <p className="text-center">
          <Link href="/login" className={textLinkClass}>
            Back to sign in
          </Link>
        </p>
      </form>
    </>
  );
}
