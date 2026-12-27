import type { ReactNode } from "react";

import { Logo } from "@/components/logo";

export default function OnboardingRouteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF8]">
      <header className="px-6 py-6 sm:px-10">
        <Logo />
      </header>
      <main className="flex flex-1 justify-center px-6 pb-16 pt-4 sm:px-10">
        <div className="w-full max-w-[600px]">{children}</div>
      </main>
    </div>
  );
}
