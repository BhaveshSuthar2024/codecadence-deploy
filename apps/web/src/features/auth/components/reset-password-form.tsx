"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";

import { Button, textLinkClass } from "@/components/ui/button";
import { resetPasswordSchema, type ResetPasswordValues } from "../schemas/reset-password-schema";
import { AuthFlowError, resetPassword } from "../services/auth-service";
import type { ResetLinkStatus } from "../types/auth";
import { AuthHeader } from "./auth-header";
import { AuthResult } from "./auth-result";
import { FieldError } from "./field-error";
import { PasswordInput } from "./password-input";
import { PasswordStrengthMeter } from "./password-strength";

type View = "form" | "success" | "failed" | ResetLinkStatus;

interface ResetPasswordFormProps {
  /** Sensitive. Kept out of form state; only passed to the service on submit. */
  token?: string;
  initialStatus?: ResetLinkStatus;
}

const labelClass = "mb-1.5 block text-sm font-medium text-[#202020]";

export function ResetPasswordForm({ token, initialStatus }: ResetPasswordFormProps) {
  const [view, setView] = useState<View>(initialStatus ?? "form");

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    mode: "onTouched",
    defaultValues: { password: "", confirmPassword: "" },
  });

  const password = watch("password");

  const mutation = useMutation({
    mutationFn: resetPassword,
    onSuccess: () => setView("success"),
    onError: (error) => {
      // Never surface the server's own message: map to a known, generic state.
      setView(error instanceof AuthFlowError && error.kind !== "failed" ? error.kind : "failed");
    },
  });

  function onValid(values: ResetPasswordValues) {
    if (!token) {
      setView("invalid");
      return;
    }
    mutation.mutate({ token, password: values.password });
  }

  if (view === "success") {
    return (
      <AuthResult
        focusOnMount
        variant="success"
        title="Password updated!"
        description="Your password has been successfully changed. You can now sign in using your new password."
        primaryAction={{ label: "Sign in", href: "/login" }}
      />
    );
  }

  if (view === "expired" || view === "invalid") {
    return (
      <AuthResult
        focusOnMount={initialStatus === undefined}
        variant="warning"
        title={view === "expired" ? "Reset link expired" : "Invalid reset link"}
        description={
          view === "expired"
            ? "This password reset link has expired. Request a new link to continue."
            : "This link is invalid, expired, or has already been used. Please request a new password reset link."
        }
        primaryAction={{ label: "Request new link", href: "/forgot-password" }}
        secondaryAction={{ label: "Back to sign in", href: "/login" }}
      />
    );
  }

  if (view === "failed") {
    return (
      <AuthResult
        focusOnMount
        variant="error"
        title="Unable to reset password"
        description="We couldn’t update your password. Please try again."
        primaryAction={{
          label: "Try again",
          onClick: () => {
            mutation.reset();
            setView("form");
          },
        }}
        secondaryAction={{ label: "Request new link", href: "/forgot-password" }}
      />
    );
  }

  return (
    <>
      <AuthHeader title="Create a new password" description="Choose a strong password that you haven’t used before." />

      <form noValidate onSubmit={handleSubmit(onValid)} className="space-y-5">
        <div>
          <label htmlFor="password" className={labelClass}>
            New password
          </label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            placeholder="Enter your new password"
            invalid={!!errors.password}
            aria-describedby={errors.password ? "password-error password-requirements" : "password-requirements"}
            {...register("password")}
          />
          <FieldError id="password-error" message={errors.password?.message} />
          <PasswordStrengthMeter id="password-requirements" password={password} />
        </div>

        <div>
          <label htmlFor="confirmPassword" className={labelClass}>
            Confirm new password
          </label>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            placeholder="Re-enter your new password"
            invalid={!!errors.confirmPassword}
            aria-describedby={errors.confirmPassword ? "confirmPassword-error" : undefined}
            {...register("confirmPassword")}
          />
          <FieldError id="confirmPassword-error" message={errors.confirmPassword?.message} />
        </div>

        <Button type="submit" className="w-full" loading={mutation.isPending}>
          {mutation.isPending ? "Resetting password…" : "Reset password"}
        </Button>

        <p className="text-center">
          <Link href="/login" className={textLinkClass}>
            Back to sign in
          </Link>
        </p>
      </form>
    </>
  );
}
