export type EditorTheme = "light" | "dark";
export type EditorThemePreference = EditorTheme | "system";

export const EDITOR_THEME_STORAGE_KEY = "lorendoc.editor.theme";

export function parseStoredEditorTheme(
  raw: string | null,
): EditorThemePreference | null {
  if (raw === "light" || raw === "dark" || raw === "system") {
    return raw;
  }
  return null;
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

export function resolveEditorTheme(
  preference: EditorThemePreference,
  systemDark = systemPrefersDark(),
): EditorTheme {
  if (preference === "light" || preference === "dark") {
    return preference;
  }
  return systemDark ? "dark" : "light";
}

/**
 * Load the editor theme preference. Missing storage falls back to system so
 * the first paint follows the OS preference without locking the choice.
 */
export function loadEditorThemePreference(): EditorThemePreference {
  if (typeof window === "undefined") {
    return "system";
  }
  const stored = parseStoredEditorTheme(
    window.localStorage.getItem(EDITOR_THEME_STORAGE_KEY),
  );
  if (stored !== null) {
    return stored;
  }
  return "system";
}

export function saveEditorThemePreference(
  theme: EditorThemePreference,
): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(EDITOR_THEME_STORAGE_KEY, theme);
}

export function applyEditorTheme(theme: EditorTheme): void {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
}

export function clearEditorTheme(): void {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.removeProperty("color-scheme");
}

/** @deprecated Prefer explicit preference menu; kept for callers that still toggle. */
export function toggleEditorTheme(theme: EditorTheme): EditorTheme {
  return theme === "dark" ? "light" : "dark";
}
