import type { Config } from "tailwindcss";

// Dashboard colours come from CSS variables (see globals.css) so light/dark share one set of class names.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Inter Variable"',
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "sans-serif",
        ],
      },
      colors: {
        canvas: token("canvas"),
        surface: token("surface"),
        ink: token("ink"),
        "ink-2": token("ink-2"),
        "ink-3": token("ink-3"),
        line: token("line"),
        hover: token("hover"),
        active: token("active"),
        accent: token("accent"),
        easy: token("easy"),
        medium: token("medium"),
        hard: token("hard"),
      },
    },
  },
  plugins: [],
};

export default config;
