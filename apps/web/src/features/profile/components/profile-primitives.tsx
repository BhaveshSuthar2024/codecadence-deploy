import type { ReactNode } from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";

export function ProfileSection({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("min-w-0", className)}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-ink">
            {title}
          </h2>
          {description && (
            <p className="mt-1 text-[13px] text-ink-2">{description}</p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ProfilePanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-lg border border-line bg-surface",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function InlineLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="focus-ring rounded text-[13px] font-medium text-accent hover:underline"
    >
      {children}
    </Link>
  );
}

export function ProfileRequestError({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}) {
  return (
    <ProfilePanel className="p-6 text-center">
      <p role="alert" className="text-sm text-ink-2">
        {message}
      </p>
      <button
        type="button"
        onClick={retry}
        className="focus-ring mt-3 rounded-md border border-line px-3 py-2 text-sm hover:bg-hover"
      >
        Try again
      </button>
    </ProfilePanel>
  );
}

export function EmptyProfileState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-surface px-5 py-10 text-center">
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-ink-2">
        {description}
      </p>
    </div>
  );
}

export function ProfileLoadingState() {
  return (
    <div
      role="status"
      aria-label="Loading profile"
      className="mx-auto w-full space-y-5 px-4 py-6 sm:px-6 lg:px-8"
    >
      <div className="h-36 animate-pulse rounded-lg border border-line bg-surface" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="h-24 animate-pulse rounded-lg border border-line bg-surface"
          />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-lg border border-line bg-surface" />
    </div>
  );
}
