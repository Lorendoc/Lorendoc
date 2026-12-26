import type { EditorView } from "@codemirror/view";

export interface InsertionTarget {
  text: string;
  insert(markdown: string): void;
}

export type FocusedTableCell = {
  element: HTMLElement;
  view: EditorView;
  tableFrom: number;
  tableTo: number;
  kind: "header" | "body";
  row: number;
  col: number;
  getMarkdown: () => string;
  /** Apply inline wrap to current DOM selection inside the cell, update draft. */
  wrapSelection: (before: string, after?: string) => void;
  captureInsertion: () => InsertionTarget;
  commit: () => void;
};

let focusedCell: FocusedTableCell | null = null;

export function setFocusedTableCell(cell: FocusedTableCell | null): void {
  focusedCell = cell;
}

export function getFocusedTableCell(): FocusedTableCell | null {
  return focusedCell;
}
