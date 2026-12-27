import type { AuthResultProps } from "../components/auth-result";

/** Static, informational auth screens served from `/status/[state]`. */
export const STATUS_SCREENS = {
  "session-expired": {
    variant: "info",
    title: "Your session has expired",
    description: "Please sign in again to continue your coding journey.",
    primaryAction: { label: "Sign in", href: "/login" },
  },
  "access-denied": {
    variant: "warning",
    title: "Access unavailable",
    description: "You don’t have permission to access this page.",
    primaryAction: { label: "Return to dashboard", href: "/dashboard" },
  },
} satisfies Record<string, AuthResultProps>;

export type StatusScreenKey = keyof typeof STATUS_SCREENS;
