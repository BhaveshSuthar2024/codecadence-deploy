"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, TriangleAlert, type LucideIcon } from "lucide-react";

import { Button, buttonStyles, textLinkClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type AuthResultVariant = "success" | "info" | "warning" | "error";

export interface AuthResultAction {
  label: string;
  href?: string;
  onClick?: () => void;
  loading?: boolean;
  disabled?: boolean;
}

export interface AuthResultProps {
  variant: AuthResultVariant;
  title: string;
  description: ReactNode;
  primaryAction?: AuthResultAction;
  secondaryAction?: AuthResultAction;
  /** Replaces the default variant icon (e.g. an illustration). */
  visual?: ReactNode;
  /** Extra content between the description and the actions. */
  children?: ReactNode;
  /** Extra content after the actions (e.g. a "Back to sign in" link). */
  footer?: ReactNode;
  /** Move focus to the title on mount. Use for results that replace interactive content. */
  focusOnMount?: boolean;
}

const variants: Record<AuthResultVariant, { Icon: LucideIcon; box: string }> = {
  success: { Icon: CheckCircle2, box: "border-[#BBE5C8] bg-[#F3FAF5] text-[#16A34A]" },
  info: { Icon: Info, box: "border-[#E7E5E0] bg-[#FAFAF8] text-[#202020]" },
  warning: { Icon: TriangleAlert, box: "border-[#F6D7A8] bg-[#FFF8EC] text-[#B45309]" },
  error: { Icon: AlertCircle, box: "border-[#F5C2C2] bg-[#FEF5F5] text-[#DC2626]" },
};

function PrimaryAction({ action }: { action: AuthResultAction }) {
  if (action.href && !action.disabled) {
    return (
      <Link href={action.href} className={buttonStyles({ className: "w-full" })}>
        {action.label}
      </Link>
    );
  }
  return (
    <Button className="w-full" onClick={action.onClick} loading={action.loading} disabled={action.disabled}>
      {action.label}
    </Button>
  );
}

function SecondaryAction({ action }: { action: AuthResultAction }) {
  if (action.href) {
    return (
      <Link href={action.href} className={textLinkClass}>
        {action.label}
      </Link>
    );
  }
  return (
    <button type="button" onClick={action.onClick} disabled={action.disabled} className={textLinkClass}>
      {action.label}
    </button>
  );
}

/** One result screen for every auth outcome: success, information, warning and error. */
export function AuthResult({
  variant,
  title,
  description,
  primaryAction,
  secondaryAction,
  visual,
  children,
  footer,
  focusOnMount = false,
}: AuthResultProps) {
  const { Icon, box } = variants[variant];
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus();
  }, [focusOnMount, title]);

  return (
    <section
      role={variant === "error" || variant === "warning" ? "alert" : "status"}
      className="space-y-5 text-center sm:text-left"
    >
      {visual ?? (
        <span
          className={cn("mx-auto flex h-12 w-12 items-center justify-center rounded-lg border sm:mx-0", box)}
          aria-hidden="true"
        >
          <Icon className="h-6 w-6" />
        </span>
      )}

      <div>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight text-[#202020] focus:outline-none sm:text-[28px]"
        >
          {title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#6B6B6B]">{description}</p>
      </div>

      {children}

      {(primaryAction || secondaryAction) && (
        <div className="flex flex-col gap-4">
          {primaryAction && <PrimaryAction action={primaryAction} />}
          {secondaryAction && <SecondaryAction action={secondaryAction} />}
        </div>
      )}

      {footer}
    </section>
  );
}
