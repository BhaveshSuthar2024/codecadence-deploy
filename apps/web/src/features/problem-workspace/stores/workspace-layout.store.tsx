import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Layout } from "react-resizable-panels";

import {
  DEFAULT_PERSISTED_LAYOUT,
  sanitizePersistedLayout,
  type PersistedLayout,
} from "../lib/layout-persistence";
import { LAYOUT_STORAGE_KEY, LAYOUT_VERSION } from "../lib/workspace-config";
import type { MobileTab } from "../types/workspace.types";

/**
 * Layout state only. Editor drafts and custom input are persisted independently by their panels.
 * Only `PersistedLayout` is saved (versioned); the rest is transient UI state.
 */
interface LayoutState extends PersistedLayout {
  editorMaximized: boolean;
  mobileTab: MobileTab;
  /** Incremented by resetLayout() so the layout component can re-apply the default sizes. */
  resetNonce: number;

  setProblemCollapsed: (collapsed: boolean) => void;
  setTestcaseCollapsed: (collapsed: boolean) => void;
  setEditorMaximized: (maximized: boolean) => void;
  saveHorizontal: (layout: Layout) => void;
  saveVertical: (layout: Layout) => void;
  setMobileTab: (tab: MobileTab) => void;
  resetLayout: () => void;
}

export const useWorkspaceLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      ...DEFAULT_PERSISTED_LAYOUT,
      editorMaximized: false,
      mobileTab: "description",
      resetNonce: 0,

      setProblemCollapsed: (problemCollapsed) => set({ problemCollapsed }),
      setTestcaseCollapsed: (testcaseCollapsed) => set({ testcaseCollapsed }),
      setEditorMaximized: (editorMaximized) => set({ editorMaximized }),
      saveHorizontal: (horizontal) => set({ horizontal }),
      saveVertical: (vertical) => set({ vertical }),
      setMobileTab: (mobileTab) => set({ mobileTab }),
      resetLayout: () =>
        set((state) => ({
          ...DEFAULT_PERSISTED_LAYOUT,
          editorMaximized: false,
          resetNonce: state.resetNonce + 1,
        })),
    }),
    {
      name: LAYOUT_STORAGE_KEY,
      version: LAYOUT_VERSION,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: ({
        horizontal,
        vertical,
        problemCollapsed,
        testcaseCollapsed,
      }): PersistedLayout => ({
        horizontal,
        vertical,
        problemCollapsed,
        testcaseCollapsed,
      }),
      // Runs for old versions; sanitising also covers hand-edited or corrupted data.
      migrate: (persisted) => sanitizePersistedLayout(persisted),
      merge: (persisted, current) => ({
        ...current,
        ...sanitizePersistedLayout(persisted),
      }),
    },
  ),
);
