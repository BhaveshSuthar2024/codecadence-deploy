import type { ReactNode } from "react";

import { AppShell } from "@/features/app-shell/app-shell";
import {
  createSidebarInitScript,
  createThemeInitScript,
} from "@/features/app-shell/theme-script";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <script
        dangerouslySetInnerHTML={{
          __html: `${createThemeInitScript("dark")}${createSidebarInitScript()}`,
        }}
      />
      <AppShell themeFallback="dark">{children}</AppShell>
    </>
  );
}
