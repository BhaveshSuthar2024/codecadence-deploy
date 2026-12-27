import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

interface OptionCardProps {
  type: "checkbox" | "radio";
  name: string;
  value: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}

/** A native checkbox/radio (keyboard and screen-reader friendly) styled as a selectable card. */
export function OptionCard({ type, name, value, label, checked, onChange }: OptionCardProps) {
  return (
    <label
      className={cn(
        "flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-lg border bg-white px-4 py-3 text-sm font-medium text-[#202020] transition-colors",
        "focus-within:ring-2 focus-within:ring-[#202020] focus-within:ring-offset-2 focus-within:ring-offset-[#FAFAF8]",
        checked ? "border-[#202020]" : "border-[#E7E5E0] hover:border-[#D3D0C8]",
      )}
    >
      <input type={type} name={name} value={value} checked={checked} onChange={onChange} className="sr-only" />
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={cn(
          "flex h-5 w-5 shrink-0 items-center justify-center border transition-colors",
          type === "radio" ? "rounded-full" : "rounded-[5px]",
          checked ? "border-[#F28C28] bg-[#F28C28]" : "border-[#CFCBC3] bg-white",
        )}
      >
        {checked && <Check className="h-3 w-3 text-[#202020]" strokeWidth={3} />}
      </span>
    </label>
  );
}
