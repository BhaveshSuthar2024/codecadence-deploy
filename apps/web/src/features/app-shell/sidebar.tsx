"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { AccountMenu } from "./account-menu";
import { Brand } from "./brand";
import { NAV_GROUPS, type NavItem } from "./nav-config";
import { ThemeToggle } from "./theme-toggle";

function NavLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      prefetch={false}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      title={collapsed ? item.label : undefined}
      className={cn(
        "focus-ring flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors duration-150",
        collapsed && "justify-center px-0",
        active
          ? "bg-active font-medium text-ink"
          : "text-ink-2 hover:bg-hover hover:text-ink",
      )}
      data-sidebar-link
    >
      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
      {!collapsed && (
        <span data-sidebar-label className="truncate">
          {item.label}
        </span>
      )}
    </Link>
  );
}

export function SidebarContent({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          "flex h-14 shrink-0 items-center",
          collapsed ? "justify-center" : "px-4",
        )}
      >
        <Brand collapsed={collapsed} />
      </div>

      <nav
        aria-label="Primary"
        className="flex-1 space-y-4 overflow-y-auto px-2 py-2"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {collapsed ? (
              <div role="separator" className="mx-2 mb-2 h-px bg-line" />
            ) : (
              <p data-sidebar-group-title className="mb-1 px-2.5 text-[11px] font-medium tracking-wide text-ink-2">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.href}>
                  <NavLink
                    item={item}
                    collapsed={collapsed}
                    onNavigate={onNavigate}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div
        data-sidebar-footer
        className={cn(
          "shrink-0 border-t border-line p-2",
          collapsed
            ? "flex flex-col items-center gap-1"
            : "flex items-center gap-1",
        )}
      >
        <AccountMenu
          variant="full"
          side="top"
          align="start"
          collapsed={collapsed}
        />
        <ThemeToggle />
      </div>
    </div>
  );
}
