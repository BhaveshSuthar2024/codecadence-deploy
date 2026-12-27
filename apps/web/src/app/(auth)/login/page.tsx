import type { Metadata } from "next";

import { AuthDivider } from "@/features/auth/components/auth-divider";
import { AuthHeader } from "@/features/auth/components/auth-header";
import { LoginForm } from "@/features/auth/components/login-form";
import { SocialLogin } from "@/features/auth/components/social-login";

export const metadata: Metadata = {
  title: "Sign in | CodeCadence",
};

export default function LoginPage() {
  return (
    <>
      <AuthHeader title="Welcome back!" description="Continue your journey with CodeCadence." />
      <SocialLogin />
      <AuthDivider />
      <LoginForm />
    </>
  );
}
