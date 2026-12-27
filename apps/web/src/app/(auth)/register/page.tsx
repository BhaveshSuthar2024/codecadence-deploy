import type { Metadata } from "next";

import { AuthDivider } from "@/features/auth/components/auth-divider";
import { AuthHeader } from "@/features/auth/components/auth-header";
import { RegisterForm } from "@/features/auth/components/register-form";
import { SocialLogin } from "@/features/auth/components/social-login";

export const metadata: Metadata = {
  title: "Create your account | CodeCadence",
};

export default function RegisterPage() {
  return (
    <>
      <AuthHeader
        title="Create your account"
        description="Start building your coding habit today."
      />
      <SocialLogin requireTermsAcceptance />
      <AuthDivider />
      <RegisterForm />
    </>
  );
}
