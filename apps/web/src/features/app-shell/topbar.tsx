"use client";

import { Bell, Flame, PanelLeft, Search } from "lucide-react";

import { controlStyles } from "@/components/ui/control";
import { Popover } from "@/components/ui/popover";
import { AccountMenu } from "./account-menu";
import { useIsMac } from "./hooks/use-is-mac";
import {
  getCurrentPracticeStreak,
  usePracticeActivity,
} from "./hooks/use-practice-activity";

interface TopbarProps {
  onToggleSidebar: () => void;
  onOpenDrawer: () => void;
}

const iconButton = controlStyles({
  variant: "ghost",
  className: "h-8 w-8 px-0",
});

export function Topbar({ onToggleSidebar, onOpenDrawer }: TopbarProps) {
  const isMac = useIsMac();
  const practiceDays = usePracticeActivity();
  const streak = getCurrentPracticeStreak(practiceDays);

  function focusSearch() {
    document.querySelector<HTMLInputElement>("[data-page-search]")?.focus();
  }

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-1.5 border-b border-line bg-canvas px-3 sm:gap-2 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label="Open navigation"
        className={`${iconButton} lg:hidden`}
      >
        <PanelLeft className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-label="Collapse or expand sidebar"
        title="Collapse or expand sidebar"
        className={`${iconButton} hidden lg:inline-flex`}
      >
        <PanelLeft className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex items-center gap-1.5 whitespace-nowrap text-[13px] text-ink-2">
          <li>Practice</li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="font-medium text-ink">
            Problems
          </li>
        </ol>
      </nav>

      <button
        type="button"
        onClick={focusSearch}
        aria-label={`Search problems (${isMac ? "Command" : "Control"} K)`}
        className={controlStyles({ className: "gap-2 text-ink-2" })}
      >
        <Search className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">Search</span>
        <kbd className="hidden rounded border border-line px-1.5 text-[11px] text-ink-2 sm:inline">
          {isMac ? "⌘ K" : "Ctrl K"}
        </kbd>
      </button>

      <span
        title={`${streak}-day practice streak`}
        aria-label={`Practice streak: ${streak} ${streak === 1 ? "day" : "days"}`}
        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-1 text-medium sm:px-2"
      >
        <Flame className="h-4 w-4" aria-hidden="true" />
        <span className="text-[13px] font-semibold tabular-nums">{streak}</span>
      </span>

      <Popover
        label="Notifications"
        align="end"
        contentClassName="w-72 p-3"
        renderTrigger={(props) => (
          <button
            type="button"
            {...props}
            aria-label="Notifications"
            className={iconButton}
          >
            <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        )}
      >
        <p className="text-[13px] font-semibold text-ink">Notifications</p>
        <p className="mt-1 text-[13px] text-ink-2">You’re all caught up.</p>
      </Popover>

      <AccountMenu variant="avatar" side="bottom" align="end" />
    </header>
  );
}
