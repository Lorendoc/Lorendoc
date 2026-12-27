export type WorkspaceEditorMode = "visual" | "preview";

export const MODE_STORAGE_KEY = "lorendoc.editor.mode";

export function parseStoredEditorMode(
  raw: string | null,
): WorkspaceEditorMode | null {
  if (raw === "visual" || raw === "preview") {
    return raw;
  }
  if (raw === "split" || raw === "source" || raw === "edit") return "preview";
  return null;
}

export function loadEditorModePreference(): WorkspaceEditorMode {
  if (typeof window === "undefined") {
    return "visual";
  }
  const stored = window.localStorage.getItem(MODE_STORAGE_KEY);
  return parseStoredEditorMode(stored) ?? "visual";
}

export function saveEditorModePreference(mode: WorkspaceEditorMode): void {
  window.localStorage.setItem(MODE_STORAGE_KEY, mode);
}

export function modeLabel(mode: WorkspaceEditorMode): string {
  switch (mode) {
    case "visual":
      return "Visual";
    case "preview":
      return "Preview";
  }
}
