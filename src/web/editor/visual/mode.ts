export type WorkspaceEditorMode = "visual" | "source" | "split" | "preview";

export const MODE_STORAGE_KEY = "lorendoc.editor.mode";

export function parseStoredEditorMode(
  raw: string | null,
): WorkspaceEditorMode | null {
  if (
    raw === "visual" ||
    raw === "source" ||
    raw === "split" ||
    raw === "preview"
  ) {
    return raw;
  }
  // Phase 1–5 stored "edit" for the CodeMirror-only mode.
  if (raw === "edit") {
    return "source";
  }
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
    case "source":
      return "Source";
    case "split":
      return "Split";
    case "preview":
      return "Preview";
  }
}
