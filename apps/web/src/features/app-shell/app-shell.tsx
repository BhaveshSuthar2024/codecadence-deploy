"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

import { Drawer } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { SIDEBAR_STORAGE_KEY } from "./theme-script";
import { SidebarContent } from "./sidebar";
import { ThemeProvider, type Theme } from "./theme-provider";
import { Topbar } from "./topbar";

export function AppShell({
  children,
  themeFallback = "system",
}: {
  children: ReactNode;
  themeFallback?: Theme | "system";
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1");
    } catch {
      // keep default
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((current) => {
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, current ? "0" : "1");
      } catch {
        // preference just won't persist
      }
      const next = !current;
      document.documentElement.dataset.ccSidebarCollapsed = String(next);
      return next;
    });
  }, []);

  return (
    <ThemeProvider fallback={themeFallback}>
      <div className="min-h-screen bg-canvas text-ink">
        <a
          href="#main"
          className="focus-ring sr-only z-50 rounded-md bg-surface px-3 py-2 text-[13px] focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
        >
          Skip to content
        </a>

        <aside
          id="app-sidebar"
          className={cn(
            "fixed inset-y-0 left-0 z-30 hidden border-r border-line bg-canvas transition-[width] duration-200 motion-reduce:transition-none lg:block",
            collapsed ? "w-[60px]" : "w-[230px]",
          )}
        >
          <SidebarContent collapsed={collapsed} />
        </aside>

        <div
          id="app-shell-content"
          className={cn("transition-[padding] duration-200 motion-reduce:transition-none", collapsed ? "lg:pl-[60px]" : "lg:pl-[230px]")}
        >
          <Topbar onToggleSidebar={toggleSidebar} onOpenDrawer={() => setDrawerOpen(true)} />
          <main id="main" tabIndex={-1} className="focus:outline-none">
            {children}
          </main>
        </div>

        <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} side="left" label="Navigation">
          <SidebarContent collapsed={false} onNavigate={() => setDrawerOpen(false)} />
        </Drawer>
      </div>
    </ThemeProvider>
  );
}