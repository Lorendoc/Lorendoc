import type { EditorView } from "@codemirror/view";

export type FocusedTableCell = {
  view: EditorView;
  tableFrom: number;
  tableTo: number;
  kind: "header" | "body";
  row: number;
  col: number;
  getMarkdown: () => string;
  /** Apply inline wrap to current DOM selection inside the cell, update draft. */
  wrapSelection: (before: string, after?: string) => void;
  insertText: (text: string) => void;
  commit: () => void;
};

let focusedCell: FocusedTableCell | null = null;

export function setFocusedTableCell(cell: FocusedTableCell | null): void {
  focusedCell = cell;
}

export function getFocusedTableCell(): FocusedTableCell | null {
  return focusedCell;
}
