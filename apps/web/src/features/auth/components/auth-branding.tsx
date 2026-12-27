"use client";

import { usePathname } from "next/navigation";

import { Logo } from "@/components/logo";
import { AuthIllustration } from "./auth-illustration";
import { RegisterIllustration } from "./register-illustration";

const content = {
  login: {
    headline: "Small steps. Big progress.",
    description:
      "Great developers aren’t built in a day. They are built through consistency, curiosity, and the willingness to improve every day.",
    tagline: "BUILD YOUR CADENCE.",
    Illustration: AuthIllustration,
  },
  recovery: {
    headline: "Small steps. Big progress.",
    description: "Every coding session brings you one step closer to becoming a better developer.",
    tagline: "YOUR JOURNEY. YOUR PACE. YOUR CADENCE.",
    Illustration: AuthIllustration,
  },
  register: {
    headline: "Every great developer starts somewhere.",
    description:
      "Build your skills one problem, one session, and one day at a time. Make progress at your own pace.",
    tagline: "YOUR JOURNEY. YOUR PACE. YOUR CADENCE.",
    Illustration: RegisterIllustration,
  },
} as const;

const REGISTER_PATHS = ["/register", "/verify-email"];
const RECOVERY_PATHS = ["/forgot-password", "/reset-password", "/status"];

export function AuthBranding() {
  const pathname = usePathname();
  const variant = REGISTER_PATHS.some((path) => pathname.startsWith(path))
    ? "register"
    : RECOVERY_PATHS.some((path) => pathname.startsWith(path))
      ? "recovery"
      : "login";
  const { headline, description, tagline, Illustration } = content[variant];

  return (
    <aside className="flex flex-col bg-[#F8F6F1] px-6 py-7 sm:px-10 sm:py-9 md:min-h-0 md:px-12 md:py-10 lg:px-16 lg:py-12">
      <Logo />

      <div className="mx-auto mt-8 flex w-full max-w-2xl flex-col md:mt-0 md:min-h-0 md:flex-1 md:justify-center">
        <p className="max-w-[15ch] text-balance text-4xl font-semibold leading-[1.08] tracking-[-0.04em] text-[#202020] sm:text-5xl lg:text-[3.5rem]">
          {headline}
        </p>
        <p className="mt-5 max-w-[34rem] text-[15px] leading-7 text-[#66645F] sm:text-base">
          {description}
        </p>

        <div className="mt-10 hidden w-full items-center justify-center md:mt-12 md:flex">
          <Illustration className="mx-auto block h-auto w-full max-w-[30rem] overflow-visible" />
        </div>
      </div>

      <p className="hidden text-[11px] font-semibold tracking-[0.18em] text-[#77736B] md:block">
        {tagline}
      </p>
    </aside>
  );
}
