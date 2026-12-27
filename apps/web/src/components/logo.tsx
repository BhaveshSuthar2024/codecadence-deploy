import Link from "next/link";

import { cn } from "@/lib/utils";

function LogoMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="14" width="5" height="8" rx="1.5" fill="#202020" />
      <rect x="9.5" y="9" width="5" height="13" rx="1.5" fill="#202020" />
      <rect x="17" y="3" width="5" height="19" rx="1.5" fill="#F28C28" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn(
        "inline-flex w-fit items-center gap-2 rounded-md text-lg tracking-tight text-[#202020]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent",
        className,
      )}
    >
      <LogoMark />
      <span>
        <span className="font-semibold">Code</span>
        <span className="font-normal">Cadence</span>
      </span>
    </Link>
  );
}
