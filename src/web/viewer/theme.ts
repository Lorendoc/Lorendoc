import type { ViewerThemePreference } from "./types";

export const VIEWER_THEME_STORAGE_KEY = "lorendoc.viewer.theme";

export function loadThemePreference(): ViewerThemePreference {
  if (typeof window === "undefined") {
    return "system";
  }
  const stored = window.localStorage.getItem(VIEWER_THEME_STORAGE_KEY);
  if (stored === "light" || stored === "dark" || stored === "system") {
    return stored;
  }
  return "system";
}

export function saveThemePreference(theme: ViewerThemePreference): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(VIEWER_THEME_STORAGE_KEY, theme);
}

export function resolveTheme(
  preference: ViewerThemePreference,
  systemDark = false,
): "light" | "dark" {
  if (preference === "light" || preference === "dark") {
    return preference;
  }
  return systemDark ? "dark" : "light";
}

export function systemPrefersDark(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return true;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}
