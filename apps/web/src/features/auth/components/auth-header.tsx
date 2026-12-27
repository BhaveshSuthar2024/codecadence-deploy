import type { ReactNode } from "react";

interface AuthHeaderProps {
  title: string;
  description: ReactNode;
}

export function AuthHeader({ title, description }: AuthHeaderProps) {
  return (
    <header className="mb-8">
      <h1 className="text-[1.875rem] font-semibold leading-tight tracking-[-0.035em] text-[#202020]">
        {title}
      </h1>
      <p className="mt-2.5 text-[15px] leading-6 text-[#6B6B6B]">{description}</p>
    </header>
  );
}
