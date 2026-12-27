"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";

import { useIsMac } from "@/features/app-shell/hooks/use-is-mac";

interface ProblemSearchProps {
  /** Committed value (from the URL). */
  value: string;
  onChange: (value: string) => void;
}

const DEBOUNCE_MS = 300;

export function ProblemSearch({ value, onChange }: ProblemSearchProps) {
  const [text, setText] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSent = useRef(value);
  const isMac = useIsMac();

  // Adopt changes that didn't come from typing here (Reset, Clear search, back/forward).
  useEffect(() => {
    if (value !== lastSent.current) {
      lastSent.current = value;
      setText(value);
    }
  }, [value]);

  // Debounced commit to the URL.
  useEffect(() => {
    const next = text.trim();
    if (next === lastSent.current) return;
    const id = window.setTimeout(() => {
      lastSent.current = next;
      onChange(next);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [text, onChange]);

  // Ctrl/Cmd + K focuses search from anywhere on the page.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  function clear() {
    setText("");
    lastSent.current = "";
    onChange("");
    inputRef.current?.focus();
  }

  return (
    <div className="relative min-w-0 w-full md:w-auto md:flex-1 md:min-w-[220px]">
      <label htmlFor="problem-search" className="sr-only">
        Search problems
      </label>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-2"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        id="problem-search"
        data-page-search
        type="text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            if (text) clear();
            else inputRef.current?.blur();
          }
        }}
        placeholder="Search by problem name or ID..."
        autoComplete="off"
        spellCheck={false}
        className="focus-ring h-10 w-full rounded-md border border-line bg-surface pl-9 pr-24 text-sm text-ink placeholder:text-ink-3 transition-colors hover:border-ink-3/60"
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
        {text ? (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear search"
            className="focus-ring inline-flex h-6 w-6 items-center justify-center rounded text-ink-2 hover:bg-hover hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <kbd
            aria-hidden="true"
            className="hidden rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-2 sm:inline"
          >
            {isMac ? "⌘ K" : "Ctrl K"}
          </kbd>
        )}
      </div>
    </div>
  );
}
