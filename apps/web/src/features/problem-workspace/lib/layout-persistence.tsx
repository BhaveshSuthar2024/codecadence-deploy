import type { Layout } from "react-resizable-panels";

import {
  DEFAULT_HORIZONTAL,
  DEFAULT_VERTICAL,
  PANEL_IDS,
} from "./workspace-config";

export interface PersistedLayout {
  /** Sizes of the panels when expanded, as percentages (never the collapsed 0). */
  horizontal: Layout;
  vertical: Layout;
  problemCollapsed: boolean;
  testcaseCollapsed: boolean;
}

export const DEFAULT_PERSISTED_LAYOUT: PersistedLayout = {
  horizontal: DEFAULT_HORIZONTAL,
  vertical: DEFAULT_VERTICAL,
  problemCollapsed: false,
  testcaseCollapsed: false,
};

function validPair(
  value: unknown,
  firstId: string,
  secondId: string,
  fallback: Layout,
): Layout {
  if (typeof value !== "object" || value === null) return fallback;
  const record = value as Record<string, unknown>;
  const a = record[firstId];
  const b = record[secondId];
  if (typeof a !== "number" || typeof b !== "number") return fallback;
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0)
    return fallback;
  const total = a + b;
  if (total < 95 || total > 105) return fallback; // stale or corrupted
  return { [firstId]: (a / total) * 100, [secondId]: (b / total) * 100 };
}

/** Anything unexpected in storage falls back to the defaults instead of breaking the workspace. */
export function sanitizePersistedLayout(raw: unknown): PersistedLayout {
  if (typeof raw !== "object" || raw === null) return DEFAULT_PERSISTED_LAYOUT;
  const value = raw as Record<string, unknown>;
  return {
    horizontal: validPair(
      value.horizontal,
      PANEL_IDS.problem,
      PANEL_IDS.workspace,
      DEFAULT_HORIZONTAL,
    ),
    vertical: validPair(
      value.vertical,
      PANEL_IDS.editor,
      PANEL_IDS.testcases,
      DEFAULT_VERTICAL,
    ),
    problemCollapsed: value.problemCollapsed === true,
    testcaseCollapsed: value.testcaseCollapsed === true,
  };
}
