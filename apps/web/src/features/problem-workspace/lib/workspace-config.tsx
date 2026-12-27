import type { Layout } from "react-resizable-panels";

// Bump LAYOUT_VERSION whenever the persisted shape changes; older data is then sanitised or discarded.
export const LAYOUT_STORAGE_KEY = "cc-workspace-layout";
export const LAYOUT_VERSION = 1;

export const PANEL_IDS = {
  problem: "problem",
  workspace: "workspace", // editor + testcases column
  editor: "editor",
  testcases: "testcases",
} as const;

// react-resizable-panels v4: a bare number means PIXELS. Percentages must be strings ("40%").
export const DEFAULT_HORIZONTAL: Layout = {
  [PANEL_IDS.problem]: 40,
  [PANEL_IDS.workspace]: 60,
};
export const DEFAULT_VERTICAL: Layout = {
  [PANEL_IDS.editor]: 65,
  [PANEL_IDS.testcases]: 35,
};

export const PANEL_LIMITS = {
  problem: { min: "280px", max: "65%" },
  workspace: { min: "360px" },
  editor: { min: "180px" },
  testcases: { min: "120px", max: "70%" },
} as const;

/** Desktop and tablet use the resizable layout; below this the workspace switches to tabs. */
export const DESKTOP_QUERY = "(min-width: 768px)";
