"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import {
  useGroupRef,
  usePanelRef,
  type Layout,
  type LayoutChangedMeta,
  type PanelImperativeHandle,
} from "react-resizable-panels";

import {
  DEFAULT_HORIZONTAL,
  DEFAULT_VERTICAL,
  PANEL_IDS,
} from "../lib/workspace-config";
import { useWorkspaceLayoutStore } from "../stores/workspace-layout.store";

/** Collapse or expand a panel so it matches `hidden`. Retries briefly: panels register a frame after mount. */
function applyCollapsed(
  handle: PanelImperativeHandle | null,
  hidden: boolean,
  attempts = 6,
) {
  if (!handle) return;
  if (hidden && !handle.isCollapsed()) handle.collapse();
  else if (!hidden && handle.isCollapsed()) handle.expand();
  if (hidden !== handle.isCollapsed() && attempts > 0) {
    requestAnimationFrame(() => applyCollapsed(handle, hidden, attempts - 1));
  }
}

/**
 * Owns the panel refs and keeps three things consistent:
 * - the persisted collapsed preferences,
 * - the transient "maximize editor" mode,
 * - the library's real panel sizes.
 */
export function useWorkspaceLayout() {
  const problemRef = usePanelRef();
  const testcasesRef = usePanelRef();
  const horizontalRef = useGroupRef();
  const verticalRef = useGroupRef();

  const problemCollapsed = useWorkspaceLayoutStore((s) => s.problemCollapsed);
  const testcaseCollapsed = useWorkspaceLayoutStore((s) => s.testcaseCollapsed);
  const editorMaximized = useWorkspaceLayoutStore((s) => s.editorMaximized);
  const resetNonce = useWorkspaceLayoutStore((s) => s.resetNonce);

  const setProblemCollapsed = useWorkspaceLayoutStore(
    (s) => s.setProblemCollapsed,
  );
  const setTestcaseCollapsed = useWorkspaceLayoutStore(
    (s) => s.setTestcaseCollapsed,
  );
  const setEditorMaximized = useWorkspaceLayoutStore(
    (s) => s.setEditorMaximized,
  );
  const saveHorizontal = useWorkspaceLayoutStore((s) => s.saveHorizontal);
  const saveVertical = useWorkspaceLayoutStore((s) => s.saveVertical);

  // Frozen on first render: re-passing defaultLayout later would re-apply it and fight the user's drag.
  const [initialHorizontal] = useState(
    () => useWorkspaceLayoutStore.getState().horizontal,
  );
  const [initialVertical] = useState(
    () => useWorkspaceLayoutStore.getState().vertical,
  );

  const problemHidden = problemCollapsed || editorMaximized;
  const testcasesHidden = testcaseCollapsed || editorMaximized;

  useLayoutEffect(
    () => applyCollapsed(problemRef.current, problemHidden),
    [problemHidden, problemRef],
  );
  useLayoutEffect(
    () => applyCollapsed(testcasesRef.current, testcasesHidden),
    [testcasesHidden, testcasesRef],
  );

  // Restore default sizes after "Reset layout" (the collapse effects above have already expanded the panels).
  useEffect(() => {
    if (resetNonce === 0) return;
    horizontalRef.current?.setLayout(DEFAULT_HORIZONTAL);
    verticalRef.current?.setLayout(DEFAULT_VERTICAL);
  }, [resetNonce, horizontalRef, verticalRef]);

  // Escape leaves maximized-editor mode. (The browser handles Escape for fullscreen itself.)
  useEffect(() => {
    if (!editorMaximized) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEditorMaximized(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [editorMaximized, setEditorMaximized]);

  // Persist sizes only when a drag or key press ends, never on every pointer move.
  // Sizes are saved only while both panels are visible, so "expanded size" is never overwritten with 0.
  const onHorizontalChanged = useCallback(
    (layout: Layout, meta: LayoutChangedMeta) => {
      if ((layout[PANEL_IDS.problem] ?? 0) > 1) saveHorizontal(layout);
      if (meta.isUserInteraction)
        setProblemCollapsed(problemRef.current?.isCollapsed() ?? false);
    },
    [problemRef, saveHorizontal, setProblemCollapsed],
  );

  const onVerticalChanged = useCallback(
    (layout: Layout, meta: LayoutChangedMeta) => {
      if (
        (layout[PANEL_IDS.testcases] ?? 0) > 1 &&
        (layout[PANEL_IDS.editor] ?? 0) > 1
      )
        saveVertical(layout);
      if (meta.isUserInteraction)
        setTestcaseCollapsed(testcasesRef.current?.isCollapsed() ?? false);
    },
    [testcasesRef, saveVertical, setTestcaseCollapsed],
  );

  return {
    refs: { problemRef, testcasesRef, horizontalRef, verticalRef },
    initialHorizontal,
    initialVertical,
    problemCollapsed,
    testcaseCollapsed,
    editorMaximized,
    setProblemCollapsed,
    setTestcaseCollapsed,
    setEditorMaximized,
    onHorizontalChanged,
    onVerticalChanged,
  };
}
