import { useSyncExternalStore } from "react";

type Theme = "dark" | "light";

const STORAGE_KEY = "kascade:theme";
const listeners = new Set<() => void>();

function stored(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null; // storage can be blocked; the theme still works for this session
  }
}

/** The saved choice, else light: the workspace is designed light-first. */
export function resolveTheme(): Theme {
  return stored() ?? "light";
}

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", theme);
}

/** Applies a theme to the page and remembers it. */
export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore: the choice just will not persist
  }
  apply(theme);
  listeners.forEach((listener) => listener());
}

/** Reads the live theme, re-rendering when it changes. */
export function useTheme(): Theme {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (document.documentElement.dataset.theme === "light" ? "light" : "dark"),
  );
}
