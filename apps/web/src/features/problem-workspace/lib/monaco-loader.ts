// Pin the actual browser download as well as the npm/type dependency. An npm
// DOMPurify override does not rewrite the sanitizer bundled in Monaco's CDN JS.
export const MONACO_CDN_VS =
  "https://cdn.jsdelivr.net/npm/monaco-editor@0.58.0/min/vs";
export function configureMonacoLoader(loader: {
  config: (options: { paths: { vs: string } }) => unknown;
}) {
  loader.config({ paths: { vs: MONACO_CDN_VS } });
}
