"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/utils";

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  side: "left" | "bottom";
  label: string;
  children: ReactNode;
}

/** Modal drawer/bottom sheet on the native <dialog>: focus trap, Escape and inert background come for free. */
export function Drawer({ open, onClose, side, label, children }: DrawerProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        "fixed m-0 max-h-none max-w-none bg-surface p-0 text-ink backdrop:bg-black/40",
        side === "left"
          ? "inset-y-0 left-0 h-full w-[260px] border-r border-line"
          : "inset-x-0 bottom-0 top-auto max-h-[85vh] w-full rounded-t-lg border-t border-line",
      )}
    >
      {open && children}
    </dialog>
  );
}