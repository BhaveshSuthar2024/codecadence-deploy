"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";

import { cn } from "@/lib/utils";

const MENU_ITEM_SELECTOR = '[role="menuitem"], [role="menuitemcheckbox"]';

export interface PopoverTriggerProps {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  "aria-expanded": boolean;
  "aria-haspopup": "dialog" | "menu";
  "aria-controls": string | undefined;
}

interface PopoverProps {
  label: string;
  renderTrigger: (props: PopoverTriggerProps) => ReactNode;
  children: ReactNode | ((api: { close: () => void }) => ReactNode);
  role?: "dialog" | "menu";
  align?: "start" | "end";
  side?: "bottom" | "top";
  className?: string;
  contentClassName?: string;
}

/** Small accessible popover/menu: closes on outside click and Escape, returns focus to the trigger. */
export function Popover({
  label,
  renderTrigger,
  children,
  role = "dialog",
  align = "start",
  side = "bottom",
  className,
  contentClassName,
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    function onMouseDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, close]);

  useEffect(() => {
    if (open && role === "menu") {
      rootRef.current?.querySelector<HTMLElement>(MENU_ITEM_SELECTOR)?.focus();
    }
  }, [open, role]);

  function onContentKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      role !== "menu" ||
      (event.key !== "ArrowDown" && event.key !== "ArrowUp")
    )
      return;
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR),
    );
    if (items.length === 0) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "ArrowDown"
        ? (index + 1) % items.length
        : (index - 1 + items.length) % items.length;
    items[next]?.focus();
  }

  return (
    <div ref={rootRef} className={cn("relative inline-block", className)}>
      {renderTrigger({
        ref: triggerRef,
        onClick: () => setOpen((value) => !value),
        "aria-expanded": open,
        "aria-haspopup": role,
        "aria-controls": open ? id : undefined,
      })}
      {open && (
        <div
          id={id}
          role={role}
          aria-label={label}
          onKeyDown={onContentKeyDown}
          className={cn(
            "absolute z-40 min-w-[200px] rounded-lg border border-line bg-surface p-1 text-[13px] text-ink shadow-sm",
            side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5",
            align === "start" ? "left-0" : "right-0",
            contentClassName,
          )}
        >
          {typeof children === "function" ? children({ close }) : children}
        </div>
      )}
    </div>
  );
}
