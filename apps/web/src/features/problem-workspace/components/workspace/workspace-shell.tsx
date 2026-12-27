"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { controlStyles } from "@/components/ui/control";
import { useMediaQuery } from "../../hooks/use-media-query";
import { useWorkspaceProblem } from "../../hooks/use-workspace-problem";
import { useSubmitCode } from "../../hooks/use-submit-code";
import { useRunCode } from "../../hooks/use-run-code";
import { DESKTOP_QUERY } from "../../lib/workspace-config";
import { useWorkspaceLayoutStore } from "../../stores/workspace-layout.store";
import type { ExecutionNotice } from "../../types/workspace.types";
import { MobileWorkspace } from "./mobile-workspace";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceLayout } from "./workspace-layout";
import { WorkspaceSkeleton } from "./workspace-skeleton";
import { WorkspaceStateScreen } from "./workspace-state-screen";

/** Loads the problem, then renders the resizable layout (desktop/tablet) or the tabbed one (mobile). */
export function WorkspaceShell({ slug }: { slug: string }) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const { data, isPending, isError, notFound, refetch } =
    useWorkspaceProblem(slug);
  const [layoutHydrated, setLayoutHydrated] = useState(false);
  const [executionNotice, setExecutionNotice] =
    useState<ExecutionNotice | null>(null);
  const [customInput, setCustomInput] = useState({ slug, value: "" });
  const onCustomInputChange = useCallback(
    (value: string) => {
      setCustomInput({ slug, value });
    },
    [slug],
  );
  const run = useRunCode(slug);
  const submission = useSubmitCode(data?.problem.databaseId, slug);

  useEffect(() => {
    let active = true;
    async function hydrateLayout() {
      try {
        await useWorkspaceLayoutStore.persist.rehydrate();
      } catch (error) {
        console.error("Could not restore the problem workspace layout.", error);
      } finally {
        if (active) setLayoutHydrated(true);
      }
    }
    void hydrateLayout();
    return () => {
      active = false;
    };
  }, []);

  function requestRun(languageId: number, sourceCode: string) {
    if (run.control.disabled) return;
    if (!sourceCode.trim()) {
      setExecutionNotice({
        action: "run",
        message: "Write a solution before you run it.",
      });
      return;
    }

    if (
      run.start({
        languageId,
        sourceCode,
        stdin: customInput.slug === slug ? customInput.value : "",
      })
    )
      setExecutionNotice(null);
  }

  // Until the browser can answer the media query we cannot know which layout to mount.
  if (isDesktop === undefined || isPending || !layoutHydrated)
    return <WorkspaceSkeleton />;

  if (notFound) {
    return (
      <WorkspaceStateScreen
        title="Problem not found"
        description="This problem doesn’t exist or is no longer available."
      >
        <Link href="/problems" className={controlStyles()}>
          Back to problems
        </Link>
      </WorkspaceStateScreen>
    );
  }

  if (isError || !data) {
    return (
      <WorkspaceStateScreen
        title="Couldn’t load this problem"
        description="Something went wrong on our side. Please try again."
      >
        <button
          type="button"
          onClick={() => refetch()}
          className={controlStyles()}
        >
          Try again
        </button>
        <Link href="/problems" className={controlStyles({ variant: "ghost" })}>
          Back to problems
        </Link>
      </WorkspaceStateScreen>
    );
  }

  return (
    <div className="problem-workspace flex h-dvh flex-col bg-canvas text-ink">
      <WorkspaceHeader
        problem={data.problem}
        previousSlug={data.previousSlug}
        nextSlug={data.nextSlug}
        showLayoutControls={isDesktop}
      />
      <main className="min-h-0 flex-1">
        {isDesktop ? (
          <WorkspaceLayout
            problem={data.problem}
            executionNotice={executionNotice}
            run={run}
            onCustomInputChange={onCustomInputChange}
            onRun={requestRun}
            onSubmit={submission.start}
            submission={submission}
          />
        ) : (
          <MobileWorkspace
            problem={data.problem}
            executionNotice={executionNotice}
            run={run}
            onCustomInputChange={onCustomInputChange}
            onRun={requestRun}
            onSubmit={submission.start}
            submission={submission}
          />
        )}
      </main>
    </div>
  );
}
