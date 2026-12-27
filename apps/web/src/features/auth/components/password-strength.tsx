import { Check, Circle } from "lucide-react";

import { cn } from "@/lib/utils";
import { getPasswordChecks, getPasswordStrength, type PasswordStrength } from "../lib/password-strength";

const levels: Record<Exclude<PasswordStrength, "empty">, { label: string; filled: number; color: string }> = {
  weak: { label: "Weak", filled: 1, color: "bg-[#DC2626]" },
  medium: { label: "Medium", filled: 2, color: "bg-[#F28C28]" },
  strong: { label: "Strong", filled: 3, color: "bg-[#16A34A]" },
};

export function PasswordStrengthMeter({ password, id }: { password: string; id: string }) {
  const strength = getPasswordStrength(password);
  const level = strength === "empty" ? null : levels[strength];

  return (
    <div id={id} className="mt-3">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1.5" aria-hidden="true">
          {[1, 2, 3].map((segment) => (
            <span
              key={segment}
              className={cn("h-1.5 flex-1 rounded-full bg-[#E7E5E0] transition-colors", level && segment <= level.filled && level.color)}
            />
          ))}
        </div>
        <p className="w-28 text-right text-xs text-[#6B6B6B]" aria-live="polite">
          {level ? `Strength: ${level.label}` : "Strength: —"}
        </p>
      </div>

      <ul className="mt-3 space-y-1.5">
        {getPasswordChecks(password).map((check) => (
          <li key={check.id} className={cn("flex items-center gap-2 text-xs", check.met ? "text-[#202020]" : "text-[#6B6B6B]")}>
            {check.met ? (
              <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
            ) : (
              <Circle className="h-3.5 w-3.5 text-[#B5B1A8]" aria-hidden="true" />
            )}
            <span>
              {check.label}
              <span className="sr-only">{check.met ? " (met)" : " (not met)"}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
