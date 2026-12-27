const MONACO_LANGUAGE_BY_SLUG: Record<string, string> = {
  cpp: "cpp",
  java: "java",
  javascript: "javascript",
  python: "python",
};

export const DEFAULT_LANGUAGE_SLUG = "javascript";

export function getMonacoLanguage(languageSlug: string): string {
  return MONACO_LANGUAGE_BY_SLUG[languageSlug] ?? "plaintext";
}

export function hasMonacoLanguage(languageSlug: string): boolean {
  return Object.prototype.hasOwnProperty.call(
    MONACO_LANGUAGE_BY_SLUG,
    languageSlug,
  );
}
