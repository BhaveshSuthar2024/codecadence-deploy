"use client";

import Link from "next/link";
import { ChevronsUpDown, LogOut, Settings, User } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

import { Popover } from "@/components/ui/popover";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { ApiError } from "@/lib/api/api-error";
import { cn } from "@/lib/utils";

interface AccountMenuProps {
  /** "full" shows avatar + name (sidebar); "avatar" shows only the avatar (header). */
  variant: "full" | "avatar";
  side?: "top" | "bottom";
  align?: "start" | "end";
  collapsed?: boolean;
}

const itemClass =
  "focus-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-ink hover:bg-hover";

export function AccountMenu({
  variant,
  side = "bottom",
  align = "end",
  collapsed = false,
}: AccountMenuProps) {
  const { user: authUser, logout, isLoggingOut } = useAuth();
  const router = useRouter();
  const username =
    authUser?.profile.username ?? authUser?.email.split("@")[0] ?? "account";
  const displayName =
    authUser?.profile.displayName ??
    authUser?.profile.username ??
    authUser?.email ??
    "Your account";
  const initials = (authUser?.profile.displayName ?? username)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("") || "U";
  const showName = variant === "full" && !collapsed;

  async function handleLogout(close: () => void) {
    close();
    try {
      await logout();
      router.replace("/login");
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        router.replace("/login");
        router.refresh();
        return;
      }
      toast.error(
        error instanceof Error ? error.message : "Unable to sign out. Try again.",
      );
    }
  }

  return (
    <Popover
      label="Account"
      role="menu"
      side={side}
      align={align}
      className={showName ? "min-w-0 flex-1" : undefined}
      contentClassName="w-56"
      renderTrigger={(props) => (
        <button
          type="button"
          {...props}
          aria-label="Account menu"
          data-sidebar-account-trigger={variant === "full" ? true : undefined}
          className={cn(
            "focus-ring flex items-center gap-2 rounded-md text-left transition-colors hover:bg-hover",
            showName ? "w-full p-1.5" : "p-0.5",
          )}
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-active text-[11px] font-semibold text-ink"
          >
            {initials}
          </span>
          {showName && (
            <>
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                {username}
              </span>
              <ChevronsUpDown
                className="h-4 w-4 shrink-0 text-ink-2"
                aria-hidden="true"
              />
            </>
          )}
        </button>
      )}
    >
      {({ close }) => (
        <>
          <div className="px-2 py-1.5">
            <p className="truncate text-[13px] font-medium text-ink">
              {displayName}
            </p>
            <p className="truncate text-xs text-ink-2">@{username}</p>
          </div>
          <div role="separator" className="my-1 h-px bg-line" />
          <Link
            href="/profile"
            role="menuitem"
            prefetch={false}
            onClick={close}
            className={itemClass}
          >
            <User className="h-4 w-4 text-ink-2" aria-hidden="true" />
            Profile
          </Link>
          <Link
            href="/settings"
            role="menuitem"
            prefetch={false}
            onClick={close}
            className={itemClass}
          >
            <Settings className="h-4 w-4 text-ink-2" aria-hidden="true" />
            Settings
          </Link>
          <div role="separator" className="my-1 h-px bg-line" />
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            disabled={isLoggingOut}
            onClick={() => void handleLogout(close)}
          >
            <LogOut className="h-4 w-4 text-ink-2" aria-hidden="true" />
            {isLoggingOut ? "Signing out…" : "Sign out"}
          </button>
        </>
      )}
    </Popover>
  );
}
