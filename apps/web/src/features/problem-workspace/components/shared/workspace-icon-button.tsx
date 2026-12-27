import type { LucideIcon } from "lucide-react";
import Link from "next/link";

import { controlStyles } from "@/components/ui/control";
import { cn } from "@/lib/utils";
import { WorkspaceTooltip } from "./workspace-tooltip";

interface WorkspaceIconButtonProps {
  icon: LucideIcon;
  /** Accessible name and tooltip text. */
  label: string;
  shortcut?: string;
  onClick?: () => void;
  /** Renders a link instead of a button. */
  href?: string;
  disabled?: boolean;
  /** For toggle buttons (fullscreen, panel visibility). */
  pressed?: boolean;
  className?: string;
}

const base = "h-8 w-8 px-0";

export function WorkspaceIconButton({
  icon: Icon,
  label,
  shortcut,
  onClick,
  href,
  disabled = false,
  pressed,
  className,
}: WorkspaceIconButtonProps) {
  const classes = controlStyles({
    variant: "ghost",
    className: cn(base, pressed && "bg-active text-ink", className),
  });
  const content = <Icon className="h-[18px] w-[18px]" aria-hidden="true" />;

  return (
    <WorkspaceTooltip label={label} shortcut={shortcut}>
      {href && !disabled ? (
        <Link href={href} aria-label={label} className={classes}>
          {content}
        </Link>
      ) : (
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={pressed}
          className={classes}
        >
          {content}
        </button>
      )}
    </WorkspaceTooltip>
  );
}
