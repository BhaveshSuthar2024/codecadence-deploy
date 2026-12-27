import type { ReactNode } from "react";

import { ThemeProvider } from "@/features/app-shell/theme-provider";
import { createThemeInitScript } from "@/features/app-shell/theme-script";
import { OnboardingAccessGuard } from "@/features/auth/components/onboarding-access-guard";
import { RunCodeProvider } from "@/features/problem-workspace/hooks/use-run-code";

export default function WorkspaceRouteLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <script
        dangerouslySetInnerHTML={{ __html: createThemeInitScript("dark") }}
      />
      <ThemeProvider fallback="dark">
        <OnboardingAccessGuard>
          <RunCodeProvider>{children}</RunCodeProvider>
        </OnboardingAccessGuard>
      </ThemeProvider>
    </>
  );
}
