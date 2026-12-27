import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";

export const metadata: Metadata = {
  title: "Forgot your password? | CodeCadence",
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
