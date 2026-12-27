"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { textLinkClass } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useUsernameAvailability } from "../hooks/use-username-availability";
import { useRegister } from "../hooks/use-register";
import { registerSchema, type RegisterFormValues } from "../schemas/register-schema";
import { AuthNotice } from "./auth-notice";
import { FieldError } from "./field-error";
import { PasswordInput } from "./password-input";
import { PasswordStrengthMeter } from "./password-strength";
import { UsernameInput, UsernameMessage } from "./username-input";

const labelClass = "mb-1.5 block text-sm font-medium text-[#202020]";

export function RegisterForm() {
  const [notice, setNotice] = useState<string | null>(null);
  const router = useRouter();

  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    mode: "onTouched",
    defaultValues: { displayName: "", username: "", email: "", password: "", acceptTerms: false },
  });

  const password = watch("password");
  const username = watch("username");
  const usernameStatus = useUsernameAvailability(username);

  const mutation = useRegister();

  async function onValid(values: RegisterFormValues) {
    if (usernameStatus === "taken") {
      setError("username", { message: "This username is already taken" }, { shouldFocus: true });
      return;
    }
    setNotice(null);
    try {
      const result = await mutation.mutateAsync({
        displayName: values.displayName,
        username: values.username,
        email: values.email,
        password: values.password,
        acceptTerms: values.acceptTerms,
      });
      toast.success(result.message);
      router.push(
        `/verify-email?from=register&email=${encodeURIComponent(result.user.email)}`,
      );
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "We couldn’t create your account. Try again in a moment.",
      );
    }
  }

  return (
    <form onSubmit={handleSubmit(onValid)} noValidate className="space-y-5">
      <div>
        <label htmlFor="displayName" className={labelClass}>
          Display name
        </label>
        <Input
          id="displayName"
          autoComplete="name"
          placeholder="e.g. Alex Johnson"
          invalid={!!errors.displayName}
          aria-describedby={errors.displayName ? "displayName-error" : undefined}
          {...register("displayName")}
        />
        <FieldError id="displayName-error" message={errors.displayName?.message} />
      </div>

      <div>
        <label htmlFor="username" className={labelClass}>
          Username
        </label>
        <UsernameInput
          id="username"
          placeholder="Choose a username"
          invalid={!!errors.username || usernameStatus === "taken"}
          aria-describedby="username-message"
          {...register("username")}
        />
        <UsernameMessage id="username-message" status={usernameStatus} username={username} error={errors.username?.message} />
      </div>

      <div>
        <label htmlFor="email" className={labelClass}>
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

      <div>
        <label htmlFor="password" className={labelClass}>
          Password
        </label>
        <PasswordInput
          id="password"
          autoComplete="new-password"
          placeholder="Create a strong password"
          invalid={!!errors.password}
          aria-describedby={errors.password ? "password-error password-requirements" : "password-requirements"}
          {...register("password")}
        />
        <FieldError id="password-error" message={errors.password?.message} />
        <PasswordStrengthMeter id="password-requirements" password={password} />
      </div>

      <div>
        <label className="flex items-start gap-2.5 text-sm leading-snug text-[#202020]">
          <Checkbox
            className="mt-0.5 shrink-0"
            aria-describedby={errors.acceptTerms ? "terms-error" : undefined}
            aria-invalid={errors.acceptTerms ? true : undefined}
            {...register("acceptTerms")}
          />
          <span>
            I agree to the{" "}
            <Link href="/terms" target="_blank" rel="noopener noreferrer" className={textLinkClass}>
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href="/privacy" target="_blank" rel="noopener noreferrer" className={textLinkClass}>
              Privacy Policy
            </Link>
            .
          </span>
        </label>
        <FieldError id="terms-error" message={errors.acceptTerms?.message} />
      </div>

      <Button type="submit" className="w-full" loading={mutation.isPending}>
        {mutation.isPending ? "Creating account…" : "Create account"}
      </Button>

      <div role={mutation.isError ? "alert" : "status"} aria-live="polite">
        {notice && <AuthNotice variant="error">{notice}</AuthNotice>}
      </div>

      <p className="text-center text-sm text-[#6B6B6B]">
        Already have an account?{" "}
        <Link
          href="/login"
          className="rounded font-semibold text-[#202020] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020] focus-visible:ring-offset-2"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
