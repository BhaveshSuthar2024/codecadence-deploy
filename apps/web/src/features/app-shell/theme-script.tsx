// Deliberately NOT a "use client" module: server layouts call createThemeInitScript() directly.

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "cc-theme";
export const SIDEBAR_STORAGE_KEY = "cc-sidebar-collapsed";

export function createSidebarInitScript() {
  return `(function(){try{document.documentElement.dataset.ccSidebarCollapsed=localStorage.getItem("${SIDEBAR_STORAGE_KEY}")==="1"?"true":"false"}catch(e){document.documentElement.dataset.ccSidebarCollapsed="false"}})();`;
}

/**
 * Runs before first paint (inlined in a layout) so there is no light/dark flash.
 * `fallback` is used when the user has no saved preference: "system" follows the OS.
 */
export function createThemeInitScript(fallback: Theme | "system" = "system") {
  return `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t="${fallback}"==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):"${fallback}"}document.documentElement.classList.toggle("dark",t==="dark")}catch(e){}})();`;
}

export const themeInitScript = createThemeInitScript();
