"use client";

import dynamic from "next/dynamic";
import { useRef } from "react";
import type { EditorProps } from "@monaco-editor/react";

import { useTheme } from "@/features/app-shell/theme-provider";
import { getMonacoLanguage } from "../../lib/editor-language";
import { configureMonacoLoader } from "../../lib/monaco-loader";

const MonacoEditor = dynamic<EditorProps>(
  () =>
    import("@monaco-editor/react").then((module) => {
      configureMonacoLoader(module.loader);
      return module.Editor;
    }),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-xs text-ink-3">
        Loading editor…
      </div>
    ),
  },
);

interface CodeEditorProps {
  code: string;
  languageSlug: string;
  modelPath: string;
  fontSize: number;
  wordWrap: boolean;
  onChange: (code: string) => void;
  onRun: () => void;
  onSubmit: () => void;
}

export function CodeEditor({
  code,
  languageSlug,
  modelPath,
  fontSize,
  wordWrap,
  onChange,
  onRun,
  onSubmit,
}: CodeEditorProps) {
  const { theme } = useTheme();
  const onRunRef = useRef(onRun);
  const onSubmitRef = useRef(onSubmit);
  onRunRef.current = onRun;
  onSubmitRef.current = onSubmit;

  const onMount: EditorProps["onMount"] = (editor, monaco) => {
    editor.addAction({
      id: "codecadence.run",
      label: "Run code",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
      run: () => onRunRef.current(),
    });
    editor.addAction({
      id: "codecadence.submit",
      label: "Submit solution",
      keybindings: [
        monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter,
      ],
      run: () => onSubmitRef.current(),
    });
  };

  const beforeMount: EditorProps["beforeMount"] = (monaco) => {
    monaco.editor.defineTheme("codecadence-light", {
      base: "vs",
      inherit: true,
      rules: [],
      colors: {
        "editor.background": "#f0f0f0",
        "editor.foreground": "#302e29",
        "editorGutter.background": "#f0f0f0",
        "editorLineNumber.foreground": "#756e61",
        "editorLineNumber.activeForeground": "#302e29",
        "editor.lineHighlightBackground": "#e4ded1",
        "editorCursor.foreground": "#936335",
      },
    });
    monaco.editor.defineTheme("codecadence-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [],
      colors: {
        "editor.background": "#101010",
        "editor.foreground": "#eae9e6",
        "editorGutter.background": "#101010",
        "editorLineNumber.foreground": "#7c7b77",
        "editorLineNumber.activeForeground": "#eae9e6",
        "editor.lineHighlightBackground": "#303134",
        "editorCursor.foreground": "#d69d64",
      },
    });
  };

  return (
    <div className="h-full min-h-0 min-w-0">
      <MonacoEditor
        height="100%"
        path={modelPath}
        language={getMonacoLanguage(languageSlug)}
        theme={theme === "dark" ? "codecadence-dark" : "codecadence-light"}
        value={code}
        onMount={onMount}
        beforeMount={beforeMount}
        onChange={(value) => {
          if (value !== undefined) onChange(value);
        }}
        options={{
          automaticLayout: true,
          ariaLabel: "Solution code",
          autoClosingBrackets: "always",
          autoClosingQuotes: "always",
          codeLens: false,
          folding: true,
          fontSize,
          lineNumbers: "on",
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          tabSize: 4,
          wordWrap: wordWrap ? "on" : "off",
          padding: { top: 12, bottom: 12 },
          renderLineHighlight: "line",
          scrollbar: { horizontal: "auto", vertical: "auto" },
          suggestOnTriggerCharacters: true,
          quickSuggestions: true,
        }}
      />
    </div>
  );
}
