"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Code2,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Send,
  WrapText,
} from "lucide-react";

import { useAuth } from "@/features/auth/hooks/use-auth";
import { PanelFrame, PanelTitle } from "../shared/panel-frame";
import { WorkspaceIconButton } from "../shared/workspace-icon-button";
import {
  useProblemCodeTemplates,
  useWorkspaceLanguages,
} from "../../hooks/use-workspace-languages";
import {
  DEFAULT_LANGUAGE_SLUG,
  hasMonacoLanguage,
} from "../../lib/editor-language";
import { formatRunWait } from "../../lib/run-code-contract";
import type { RunControl } from "../../lib/run-code-session";
import type { WorkspaceLanguage } from "../../types/language.types";
import type { WorkspaceProblem } from "../../types/workspace.types";
import { CodeEditor } from "./code-editor";

const DRAFT_SAVE_DELAY_MS = 1_000;

interface EditorPanelProps {
  problem: WorkspaceProblem;
  onRun: (languageId: number, code: string) => void;
  onSubmit: (languageId: number, code: string) => void;
  submissionDisabled?: boolean;
  runControl: RunControl;
  actions?: ReactNode;
}

export function EditorPanel(props: EditorPanelProps) {
  const { user, isLoading, isError } = useAuth();

  if (isLoading) {
    return <EditorPanelMessage message="Restoring your account…" />;
  }
  if (isError || !user) {
    return (
      <EditorPanelMessage message="Your session is unavailable. Reload the page to continue editing." />
    );
  }

  return (
    <EditorPanelContent
      key={`${user.id}:${props.problem.id}`}
      {...props}
      userId={user.id}
    />
  );
}

function EditorPanelMessage({ message }: { message: string }) {
  return (
    <PanelFrame
      label="Code editor"
      header={
        <PanelTitle icon={<Code2 className="h-4 w-4" />}>Code</PanelTitle>
      }
    >
      <div className="p-4 text-sm text-ink-2">{message}</div>
    </PanelFrame>
  );
}

function EditorPanelContent({
  problem,
  userId,
  onRun,
  onSubmit,
  submissionDisabled = false,
  runControl,
  actions,
}: EditorPanelProps & { userId: string }) {
  const languagesQuery = useWorkspaceLanguages(true);
  const templatesQuery = useProblemCodeTemplates(problem.slug, true);
  const [selectedLanguageId, setSelectedLanguageId] = useState<number | null>(
    null,
  );
  const [codeByLanguage, setCodeByLanguage] = useState<Record<number, string>>(
    {},
  );
  const [initializedLanguages, setInitializedLanguages] = useState<
    Record<number, true>
  >({});
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [saveStatus, setSaveStatus] = useState("Restoring draft…");
  const [fontSize, setFontSize] = useState(14);
  const [wordWrap, setWordWrap] = useState(true);
  const pendingDraftRef = useRef<{
    key: string;
    code: string;
    canPersist: boolean;
  } | null>(null);

  const languages = languagesQuery.data ?? [];
  const selectedLanguage = languages.find(
    (language) => language.id === selectedLanguageId,
  );
  const codeReady =
    selectedLanguage !== undefined &&
    initializedLanguages[selectedLanguage.id] === true;
  const code = selectedLanguage
    ? (codeByLanguage[selectedLanguage.id] ?? "")
    : "";
  const { phase, remainingSeconds } = runControl;
  const runDisabled = !codeReady || runControl.disabled;
  const runBusy = phase !== "idle";
  const countdown = remainingSeconds ? formatRunWait(remainingSeconds) : "";
  const runLabel =
    phase === "submitting"
      ? "Sending…"
      : phase === "running"
        ? countdown
          ? `Running ${countdown}`
          : "Running…"
        : countdown || "Run";
  const runDescription =
    phase === "submitting"
      ? "Submitting code"
      : phase === "running"
        ? "Code execution in progress"
        : countdown
          ? "Run Code is waiting to try again"
          : runDisabled && codeReady
            ? "Resolve the pending run in Test Result"
            : "Run code (Ctrl+Enter)";

  function requestSubmit() {
    if (codeReady && selectedLanguage && !submissionDisabled)
      onSubmit(selectedLanguage.id, code);
  }
  function requestRun() {
    if (!runDisabled && selectedLanguage) onRun(selectedLanguage.id, code);
  }
  const template = templatesQuery.data?.find(
    (item) => item.language.id === selectedLanguageId,
  );
  const languagePreferenceKey = `codecadence:language:${userId}:${problem.id}`;
  useEffect(() => {
    pendingDraftRef.current =
      selectedLanguageId !== null
        ? {
            key: `codecadence:draft:${userId}:${problem.id}:${selectedLanguageId}`,
            code,
            canPersist: codeReady && !storageUnavailable,
          }
        : null;
  }, [
    code,
    codeReady,
    problem.id,
    selectedLanguageId,
    storageUnavailable,
    userId,
  ]);

  useEffect(
    () => () => {
      const pendingDraft = pendingDraftRef.current;
      if (!pendingDraft?.canPersist || !pendingDraft.code.trim()) return;
      try {
        localStorage.setItem(pendingDraft.key, pendingDraft.code);
      } catch (error) {
        console.error("Could not save the final problem draft.", error);
      }
    },
    [],
  );

  useEffect(() => {
    if (!languagesQuery.data?.length) return;
    if (
      selectedLanguageId !== null &&
      languagesQuery.data.some((language) => language.id === selectedLanguageId)
    ) {
      return;
    }

    let preferredLanguage: WorkspaceLanguage | undefined;
    try {
      const savedId = Number(localStorage.getItem(languagePreferenceKey));
      preferredLanguage = languagesQuery.data.find(
        (language) => language.id === savedId,
      );
      setStorageUnavailable(false);
    } catch {
      setStorageUnavailable(true);
    }
    preferredLanguage ??=
      languagesQuery.data.find(
        (language) => language.slug === DEFAULT_LANGUAGE_SLUG,
      ) ?? languagesQuery.data[0];
    setSelectedLanguageId(preferredLanguage.id);
  }, [languagePreferenceKey, languagesQuery.data, selectedLanguageId]);

  useEffect(() => {
    if (selectedLanguageId === null || templatesQuery.isPending) return;
    if (initializedLanguages[selectedLanguageId]) return;

    const draftKey = `codecadence:draft:${userId}:${problem.id}:${selectedLanguageId}`;
    let restoredCode: string | null = null;
    try {
      const savedCode = localStorage.getItem(draftKey);
      if (savedCode?.trim()) restoredCode = savedCode;
      setStorageUnavailable(false);
    } catch {
      setStorageUnavailable(true);
    }

    const starterCode =
      templatesQuery.data?.find(
        (item) => item.language.id === selectedLanguageId,
      )?.starterCode ?? "";
    setCodeByLanguage((current) => ({
      ...current,
      [selectedLanguageId]: restoredCode ?? starterCode,
    }));
    setInitializedLanguages((current) => ({
      ...current,
      [selectedLanguageId]: true,
    }));
    setSaveStatus(restoredCode ? "Draft restored" : "Starter code loaded");
  }, [
    initializedLanguages,
    problem.id,
    selectedLanguageId,
    templatesQuery.data,
    templatesQuery.isPending,
    userId,
  ]);

  useEffect(() => {
    if (selectedLanguageId === null || !selectedLanguage) return;
    try {
      localStorage.setItem(languagePreferenceKey, String(selectedLanguageId));
    } catch {
      setStorageUnavailable(true);
    }
  }, [languagePreferenceKey, selectedLanguage, selectedLanguageId]);

  useEffect(() => {
    if (
      !codeReady ||
      selectedLanguageId === null ||
      !code.trim() ||
      storageUnavailable
    ) {
      return;
    }

    setSaveStatus("Saving draft…");
    const timeout = window.setTimeout(() => {
      const draftKey = `codecadence:draft:${userId}:${problem.id}:${selectedLanguageId}`;
      try {
        localStorage.setItem(draftKey, code);
        setSaveStatus("Draft saved locally");
      } catch {
        setStorageUnavailable(true);
        setSaveStatus("Local draft unavailable");
      }
    }, DRAFT_SAVE_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [
    code,
    codeReady,
    problem.id,
    selectedLanguageId,
    storageUnavailable,
    userId,
  ]);

  function selectLanguage(languageId: number) {
    setSelectedLanguageId(languageId);
    try {
      localStorage.setItem(languagePreferenceKey, String(languageId));
      setStorageUnavailable(false);
    } catch {
      setStorageUnavailable(true);
    }
  }

  function updateCode(nextCode: string) {
    if (selectedLanguageId === null) return;
    setCodeByLanguage((current) => ({
      ...current,
      [selectedLanguageId]: nextCode,
    }));
    setSaveStatus("Unsaved changes");
  }

  function resetCode() {
    if (!selectedLanguage || !template) return;
    if (
      code !== template.starterCode &&
      !window.confirm("Reset this language's code to its starter template?")
    ) {
      return;
    }
    updateCode(template.starterCode);
  }

  if (languagesQuery.isError && !languagesQuery.data) {
    return (
      <PanelFrame
        label="Code editor"
        header={
          <PanelTitle icon={<Code2 className="h-4 w-4" />}>Code</PanelTitle>
        }
        bodyClassName="p-4"
      >
        <p role="alert" className="text-sm text-ink-2">
          Couldn’t load supported languages.
        </p>
        <button
          type="button"
          onClick={() => void languagesQuery.refetch()}
          className="mt-3 rounded-md border border-line px-3 py-1.5 text-xs text-ink hover:bg-hover"
        >
          Retry
        </button>
      </PanelFrame>
    );
  }

  if (languagesQuery.isPending || !languagesQuery.data) {
    return <EditorPanelMessage message="Loading supported languages…" />;
  }

  if (languages.length === 0) {
    return (
      <EditorPanelMessage message="No programming languages are currently available." />
    );
  }

  return (
    <PanelFrame
      label="Code editor"
      header={
        <PanelTitle icon={<Code2 className="h-4 w-4" />}>Code</PanelTitle>
      }
      actionsClassName="min-w-0 shrink"
      actions={
        <div className="flex min-w-0 items-center gap-1">
          <div className="flex min-w-0 shrink items-center gap-1 overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0 [&::-webkit-scrollbar]:hidden">
            <label className="sr-only" htmlFor={`language-${problem.id}`}>
              Programming language
            </label>
            <select
              id={`language-${problem.id}`}
              value={selectedLanguageId ?? ""}
              onChange={(event) => selectLanguage(Number(event.target.value))}
              className="focus-ring h-8 max-w-[115px] rounded-md border border-line bg-surface px-2 text-xs text-ink"
            >
              {!selectedLanguageId && <option value="">Select language</option>}
              {languages.map((language) => (
                <option key={language.id} value={language.id}>
                  {language.name}
                </option>
              ))}
            </select>
            <WorkspaceIconButton
              icon={Minus}
              label={`Decrease editor font size (${fontSize}px)`}
              disabled={fontSize <= 10}
              onClick={() => setFontSize((size) => Math.max(10, size - 1))}
            />
            <WorkspaceIconButton
              icon={Plus}
              label={`Increase editor font size (${fontSize}px)`}
              disabled={fontSize >= 24}
              onClick={() => setFontSize((size) => Math.min(24, size + 1))}
            />
            <WorkspaceIconButton
              icon={WrapText}
              label={wordWrap ? "Disable word wrap" : "Enable word wrap"}
              pressed={wordWrap}
              onClick={() => setWordWrap((enabled) => !enabled)}
            />
            <WorkspaceIconButton
              icon={RotateCcw}
              label="Reset code to starter template"
              disabled={!template || !codeReady}
              onClick={resetCode}
            />
            {actions}
          </div>
          <button
            type="button"
            onClick={requestRun}
            title={runDescription}
            aria-label={
              countdown
                ? `${runDescription}. ${remainingSeconds} seconds remaining.`
                : runDescription
            }
            aria-keyshortcuts="Control+Enter Meta+Enter"
            disabled={runDisabled}
            aria-busy={runBusy}
            className="focus-ring inline-flex h-8 w-20 shrink-0 items-center justify-center gap-1 rounded-md border border-line bg-hover px-1 text-xs font-medium text-ink transition-colors hover:bg-active disabled:cursor-not-allowed disabled:opacity-50 sm:w-24"
          >
            {!runBusy && <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            <span className="whitespace-nowrap tabular-nums">{runLabel}</span>
          </button>
          <button
            type="button"
            onClick={requestSubmit}
            title="Submit solution (Ctrl+Shift+Enter)"
            aria-label="Submit solution"
            aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
            disabled={!codeReady || submissionDisabled}
            className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-semibold text-canvas transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Submit</span>
          </button>
        </div>
      }
      bodyClassName="flex min-h-0 flex-col overflow-hidden bg-canvas"
    >
      <div className="min-h-0 flex-1">
        {templatesQuery.isError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 text-xs text-medium"
          >
            <span>
              Couldn’t load starter templates. Your saved drafts are still
              available.
            </span>
            <button
              type="button"
              onClick={() => void templatesQuery.refetch()}
              className="focus-ring shrink-0 rounded px-2 py-1 text-ink hover:bg-hover"
            >
              Retry
            </button>
          </div>
        )}
        {selectedLanguage && !hasMonacoLanguage(selectedLanguage.slug) && (
          <p
            role="status"
            className="border-b border-line px-3 py-2 text-xs text-ink-2"
          >
            Syntax highlighting isn’t configured for {selectedLanguage.name};
            plain text editing is available.
          </p>
        )}
        {templatesQuery.isSuccess && selectedLanguage && !template && (
          <p
            role="status"
            className="border-b border-line px-3 py-2 text-xs text-ink-2"
          >
            No starter template for {selectedLanguage.name}; you can start with
            an empty file.
          </p>
        )}
        {selectedLanguage && codeReady ? (
          <CodeEditor
            code={code}
            languageSlug={selectedLanguage.slug}
            modelPath={`codecadence://${problem.id}/${selectedLanguage.id}`}
            fontSize={fontSize}
            wordWrap={wordWrap}
            onChange={updateCode}
            onRun={requestRun}
            onSubmit={requestSubmit}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-ink-3">
            {templatesQuery.isPending
              ? "Loading starter template…"
              : "Preparing editor…"}
          </div>
        )}
      </div>
      <div className="flex h-7 shrink-0 items-center justify-between border-t border-line/70 px-3 text-[11px] text-ink-3">
        <span aria-live="polite">
          {storageUnavailable ? "Local draft unavailable" : saveStatus}
        </span>
        <div className="flex items-center gap-2">
          <span>
            {selectedLanguage?.name ?? "No language"}{" "}
            <span className="mx-1">·</span> Ctrl+Enter to run
          </span>
        </div>
      </div>
    </PanelFrame>
  );
}
