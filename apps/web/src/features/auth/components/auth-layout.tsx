import type { ReactNode } from "react";

import { AuthBranding } from "./auth-branding";

/**
 * Shared split-screen shell for all (auth) routes.
 * Mobile: branding stacked above the form. md+: two equal columns.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-layout grid h-svh grid-rows-[auto_auto] overflow-y-auto bg-[#FAFAF8] md:min-h-0 md:grid-cols-2 md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
      <AuthBranding />
      <main className="flex items-start justify-center bg-white px-6 py-10 sm:px-10 md:min-h-0 md:items-center md:py-12">
        <div className="w-full max-w-[400px]">{children}</div>
      </main>
    </div>
  );
}
