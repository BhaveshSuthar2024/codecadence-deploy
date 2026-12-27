import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";

import { cn } from "@/lib/utils";

export type AuthNoticeVariant = "info" | "success" | "error";

const styles: Record<AuthNoticeVariant, { box: string; icon: string; Icon: typeof Info }> = {
  info: { box: "border-[#E7E5E0] bg-[#FAFAF8]", icon: "text-[#6B6B6B]", Icon: Info },
  success: { box: "border-[#BBE5C8] bg-[#F3FAF5]", icon: "text-[#16A34A]", Icon: CheckCircle2 },
  error: { box: "border-[#F5C2C2] bg-[#FEF5F5]", icon: "text-[#DC2626]", Icon: AlertCircle },
};

/** Render inside a persistent `role="status"` wrapper so screen readers announce changes. */
export function AuthNotice({ variant = "info", children }: { variant?: AuthNoticeVariant; children: ReactNode }) {
  const { box, icon, Icon } = styles[variant];
  return (
    <p className={cn("flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm text-[#202020]", box)}>
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", icon)} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
