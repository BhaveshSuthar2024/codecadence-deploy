"use client";

import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
} from "lucide-react";

import { ThemeToggle } from "@/features/app-shell/theme-toggle";
import { useFullscreen } from "../../hooks/use-fullscreen";
import type { WorkspaceProblem } from "../../types/workspace.types";
import { WorkspaceIconButton } from "../shared/workspace-icon-button";
import { LayoutMenu } from "./layout-menu";

interface WorkspaceHeaderProps {
  problem?: WorkspaceProblem;
  previousSlug?: string | null;
  nextSlug?: string | null;
  /** Panel controls only make sense where panels exist (desktop and tablet). */
  showLayoutControls?: boolean;
}

const problemHref = (slug: string) => `/problems/${slug}`;

export function WorkspaceHeader({
  problem,
  previousSlug = null,
  nextSlug = null,
  showLayoutControls = true,
}: WorkspaceHeaderProps) {
  const { isFullscreen, isSupported, toggle } = useFullscreen();

  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-canvas px-2">
      <WorkspaceIconButton
        icon={ArrowLeft}
        label="Back to problems"
        href="/problems"
      />

      <div className="mx-1 flex min-w-0 flex-1 items-center gap-1">
        {problem ? (
          <p
            className="min-w-0 truncate text-sm font-medium text-ink"
            title={problem.title}
          >
            <span className="mr-1.5 font-normal tabular-nums text-ink-2">
              #{problem.id}
            </span>
            {problem.title}
          </p>
        ) : (
          <span
            className="h-4 w-48 rounded bg-active motion-safe:animate-pulse"
            aria-hidden="true"
          />
        )}
      </div>

      {problem && (
        <div className="flex items-center">
          <WorkspaceIconButton
            icon={ChevronLeft}
            label="Previous problem"
            href={previousSlug ? problemHref(previousSlug) : undefined}
            disabled={!previousSlug}
          />
          <WorkspaceIconButton
            icon={ChevronRight}
            label="Next problem"
            href={nextSlug ? problemHref(nextSlug) : undefined}
            disabled={!nextSlug}
          />
        </div>
      )}

      <div className="flex items-center gap-0.5 border-l border-line pl-1">
        {showLayoutControls && <LayoutMenu />}
        {isSupported && (
          <WorkspaceIconButton
            icon={isFullscreen ? Minimize : Maximize}
            label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            pressed={isFullscreen}
            onClick={toggle}
          />
        )}
        <ThemeToggle />
      </div>
    </header>
  );
}
