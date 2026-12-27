"use client";
import dynamic from "next/dynamic";
import { useId, useState } from "react";
import type { EditorProps } from "@monaco-editor/react";
import { toast } from "sonner";
import { useTheme } from "@/features/app-shell/theme-provider";
import { getMonacoLanguage } from "../../lib/editor-language";
import { configureMonacoLoader } from "../../lib/monaco-loader";
import { controlStyles } from "@/components/ui/control";

const Monaco = dynamic<EditorProps>(
  () =>
    import("@monaco-editor/react").then((module) => {
      configureMonacoLoader(module.loader);
      return module.Editor;
    }),
  {
    ssr: false,
    loading: () => (
      <p role="status" className="p-3 text-xs text-ink-2">
        Loading syntax highlighting…
      </p>
    ),
  },
);
function HighlightedSource({
  code,
  language,
  model,
  height,
}: {
  code: string;
  language: string;
  model: string;
  height: number;
}) {
  const { theme } = useTheme();
  return (
    <Monaco
      value={code}
      language={getMonacoLanguage(language)}
      path={model}
      height={height}
      theme={theme === "dark" ? "vs-dark" : "vs"}
      keepCurrentModel={false}
      options={{
        readOnly: true,
        domReadOnly: true,
        automaticLayout: true,
        minimap: { enabled: false },
        fontSize: 13,
        lineNumbers: "on",
        scrollBeyondLastLine: false,
        renderValidationDecorations: "off",
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        contextmenu: false,
        ariaLabel: "Historical submitted source (read only)",
      }}
    />
  );
}
export function SubmissionSource({
  code,
  language,
  userId,
  id,
}: {
  code: string;
  language: string;
  userId: string;
  id: string;
}) {
  const [expanded, setExpanded] = useState(false),
    [highlight, setHighlight] = useState(false);
  const modelId = useId(),
    lines = code.split("\n").length;
  const height = expanded ? Math.min(900, Math.max(240, lines * 20)) : 240;
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Submitted code copied.");
    } catch {
      toast.error("Couldn’t copy the submitted code.");
    }
  }
  return (
    <section
      aria-label="Historical submitted source"
      className="min-w-0 rounded-lg border border-line bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h3 className="text-sm font-semibold">Submitted source (read only)</h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={controlStyles({ className: "h-8" })}
            onClick={() => void copy()}
          >
            Copy code
          </button>
          <button
            type="button"
            className={controlStyles({ className: "h-8" })}
            aria-pressed={highlight}
            onClick={() => setHighlight((value) => !value)}
          >
            {highlight ? "Plain text" : "Syntax highlighting"}
          </button>
          {lines > 12 && (
            <button
              type="button"
              className={controlStyles({ className: "h-8" })}
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Collapse code" : "Expand code"}
            </button>
          )}
        </div>
      </div>
      {highlight ? (
        <HighlightedSource
          code={code}
          language={language}
          model={`submission-source://${encodeURIComponent(userId)}/${id}/${encodeURIComponent(modelId)}`}
          height={height}
        />
      ) : (
        <pre
          aria-label="Exact historical source"
          className="overflow-auto whitespace-pre p-4 font-mono text-xs leading-5 text-ink"
          style={{ maxHeight: height }}
        >
          <code>{code}</code>
        </pre>
      )}
    </section>
  );
}
