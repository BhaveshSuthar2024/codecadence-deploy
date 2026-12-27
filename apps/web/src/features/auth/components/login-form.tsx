"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type FieldErrors } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useLogin } from "../hooks/use-login";
import { loginSchema, type LoginValues } from "../schemas/login-schema";
import { AuthNotice } from "./auth-notice";
import { FieldError } from "./field-error";
import { PasswordInput } from "./password-input";

export function LoginForm() {
  const [notice, setNotice] = useState<string | null>(null);
  const loginMutation = useLogin();
  const router = useRouter();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    mode: "onTouched", // no errors until a field is blurred or the form is submitted
    defaultValues: { email: "", password: "", rememberMe: false },
  });

  async function onValid(values: LoginValues) {
    setNotice(null);
    try {
      const result = await loginMutation.mutateAsync({
        email: values.email,
        password: values.password,
      });
      router.replace(
        result.user.onboardingCompleted ? "/problems" : "/onboarding",
      );
      router.refresh();
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "We couldn’t sign you in. Please try again.",
      );
    }
  }

  function onInvalid(fieldErrors: FieldErrors<LoginValues>) {
    setNotice(null);
    toast.error(
      fieldErrors.email?.message ??
        fieldErrors.password?.message ??
        "Check the highlighted fields.",
    );
  }

  return (
    <form onSubmit={handleSubmit(onValid, onInvalid)} noValidate className="space-y-5">
      <div>
        <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-[#202020]">
          Email address
        </label>
        <Input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="Enter your email address"
          invalid={!!errors.email}
          aria-describedby={errors.email ? "email-error" : undefined}
          {...register("email")}
        />
        <FieldError id="email-error" message={errors.email?.message} />
      </div>

      <div>
        <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-[#202020]">
          Password
        </label>
        <PasswordInput
          id="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          invalid={!!errors.password}
          aria-describedby={errors.password ? "password-error" : undefined}
          {...register("password")}
        />
        <FieldError id="password-error" message={errors.password?.message} />
      </div>

      <div className="flex items-center justify-between gap-4">
        <label className="flex items-center gap-2 text-sm text-[#202020]">
          <Checkbox {...register("rememberMe")} />
          Keep me signed in
        </label>
        <Link
          href="/forgot-password"
          className="rounded text-sm font-medium text-[#202020] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020] focus-visible:ring-offset-2"
        >
          Forgot password?
        </Link>
      </div>

      <Button type="submit" className="w-full" loading={loginMutation.isPending}>
        {loginMutation.isPending ? "Signing in…" : "Sign in"}
      </Button>

      <div role={loginMutation.isError ? "alert" : "status"} aria-live="polite">
        {notice && <AuthNotice variant="error">{notice}</AuthNotice>}
      </div>

      <p className="text-center text-sm text-[#6B6B6B]">
        Don’t have an account?{" "}
        <Link
          href="/register"
          className="rounded font-semibold text-[#202020] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020] focus-visible:ring-offset-2"
        >
          Sign up
        </Link>
      </p>
    </form>
  );
}
