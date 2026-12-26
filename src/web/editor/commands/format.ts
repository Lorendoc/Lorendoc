import { redo, undo } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { buildTableMarkdown } from "../livePreview/tables";
import { inlineEdit } from "./inline";

export function getMarkdown(view: EditorView): string {
  return view.state.doc.toString();
}

export function insertText(view: EditorView, text: string): void {
  const selection = view.state.selection.main;
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: text },
    selection: { anchor: selection.from + text.length },
    scrollIntoView: true,
  });
  view.focus();
}

const LIST_MARKER_PATTERN = /^(\s*)([-*+]\s+(?:\[[ xX]\]\s)?|\d+\.\s+)/u;

/** Shrink a selection so Markdown list markers are not wrapped by inline marks. */
export function trimListMarkersFromRange(
  doc: EditorState["doc"],
  from: number,
  to: number,
): { from: number; to: number } {
  if (to <= from) {
    return { from, to };
  }
  let nextFrom = from;
  let nextTo = to;
  const startLine = doc.lineAt(from);
  const endLine = doc.lineAt(Math.max(from, to - 1));
  for (
    let lineNumber = startLine.number;
    lineNumber <= endLine.number;
    lineNumber += 1
  ) {
    const line = doc.line(lineNumber);
    const match = LIST_MARKER_PATTERN.exec(line.text);
    if (match === null) {
      continue;
    }
    const markerEnd = line.from + match[0].length;
    if (nextFrom >= line.from && nextFrom < markerEnd) {
      nextFrom = Math.min(markerEnd, line.to);
    }
    if (nextTo > line.from && nextTo <= markerEnd) {
      nextTo = line.from;
    }
  }
  if (nextTo < nextFrom) {
    return { from, to };
  }
  return { from: nextFrom, to: nextTo };
}

export function wrapSelection(
  view: EditorView,
  before: string,
  after: string = before,
): void {
  const selection = view.state.selection.main;
  const word =
    selection.empty && before === after
      ? view.state.wordAt(selection.head)
      : null;
  const trimmed = trimListMarkersFromRange(
    view.state.doc,
    word?.from ?? selection.from,
    word?.to ?? selection.to,
  );
  const line = view.state.doc.lineAt(trimmed.from);
  const heading = /^(?:#{1,6}|>)\s+/u.exec(line.text);
  if (
    heading &&
    trimmed.from === line.from &&
    trimmed.to > line.from + heading[0].length
  ) {
    trimmed.from += heading[0].length;
  }
  const edit = inlineEdit(
    view.state.sliceDoc(line.from, view.state.doc.lineAt(trimmed.to).to),
    trimmed.from - line.from,
    trimmed.to - line.from,
    before,
    after,
    syntaxTree(view.state),
    line.from,
  );
  const anchor = line.from + edit.anchor;
  const head = line.from + edit.head;
  view.dispatch({
    changes: {
      from: line.from + edit.from,
      to: line.from + edit.to,
      insert: edit.insert,
    },
    selection:
      selection.anchor > selection.head
        ? EditorSelection.range(head, anchor)
        : EditorSelection.range(anchor, head),
    scrollIntoView: true,
  });
  view.focus();
}

export function applyBlockPrefix(
  view: EditorView,
  prefix: string,
  placeholderText = "text",
): void {
  const selection = view.state.selection.main;
  const selectedText =
    view.state.sliceDoc(selection.from, selection.to) || placeholderText;
  const lines = selectedText.split("\n").map((line) => `${prefix}${line}`);
  const insert = lines.join("\n");
  const anchor = selection.from + prefix.length;
  const head = anchor + selectedText.length;
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert },
    selection: EditorSelection.range(anchor, head),
    scrollIntoView: true,
  });
  view.focus();
}

export function setHeadingLevel(view: EditorView, level: number): void {
  const clamped = Math.max(0, Math.min(6, level));
  const selection = view.state.selection.main;
  const line = view.state.doc.lineAt(selection.from);
  const previous = /^#{1,6}\s+/u.exec(line.text)?.[0] ?? "";
  const next = clamped === 0 ? "" : `${"#".repeat(clamped)} `;
  const mapPosition = (pos: number) =>
    Math.max(line.from + next.length, pos + next.length - previous.length);
  view.dispatch({
    changes: { from: line.from, to: line.from + previous.length, insert: next },
    selection: {
      anchor: mapPosition(selection.anchor),
      head: mapPosition(selection.head),
    },
    scrollIntoView: true,
  });
  view.focus();
}

export function insertHorizontalRule(view: EditorView): void {
  insertText(view, "\n---\n");
}

export function insertCodeBlock(view: EditorView, language = ""): void {
  const fence = language.length > 0 ? `\`\`\`${language}` : "```";
  const insert = `\n${fence}\ncode\n\`\`\`\n`;
  const selection = view.state.selection.main;
  const codeStart = selection.from + fence.length + 2;
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert },
    selection: EditorSelection.range(codeStart, codeStart + 4),
    scrollIntoView: true,
  });
  view.focus();
}

export function insertTable(view: EditorView, rows = 2, cols = 2): void {
  insertTableAt(view, rows, cols);
}

/** Insert a GFM table (header + separator + body). `rows` includes the header row. */
export function insertTableAt(
  view: EditorView,
  rows: number,
  cols: number,
): void {
  const safeRows = Math.max(1, Math.min(20, Math.floor(rows)));
  const safeCols = Math.max(1, Math.min(30, Math.floor(cols)));
  const bodyRows = Math.max(0, safeRows - 1);
  const block = `\n${buildTableMarkdown(safeCols, bodyRows)}\n`;
  const selection = view.state.selection.main;
  const from = selection.from;
  view.dispatch({
    changes: { from, to: selection.to, insert: block },
    selection: { anchor: from + 1 },
    scrollIntoView: true,
  });
  view.focus();
  window.requestAnimationFrame(() => {
    const wrap = view.dom.querySelector(
      `.cm-md-table-wrap[data-table-from="${String(from + 1)}"]`,
    );
    wrap?.querySelector<HTMLElement>("th.cm-md-table-th")?.focus();
  });
}

export function undoEdit(view: EditorView): boolean {
  return undo(view);
}

export function redoEdit(view: EditorView): boolean {
  return redo(view);
}

export type FormatActiveState = {
  strong: boolean;
  emphasis: boolean;
  strikethrough: boolean;
  inlineCode: boolean;
  heading: number | null;
  bulletList: boolean;
  orderedList: boolean;
  taskList: boolean;
  blockquote: boolean;
};

export function detectActiveFormats(state: EditorState): FormatActiveState {
  const pos = state.selection.main.head;
  let strong = false;
  let emphasis = false;
  let strikethrough = false;
  let inlineCode = false;
  let heading: number | null = null;
  let bulletList = false;
  let orderedList = false;
  let taskList = false;
  let blockquote = false;

  const line = state.doc.lineAt(pos);
  const headingMatch = /^(#{1,6})\s/u.exec(line.text);
  if (headingMatch?.[1] !== undefined) {
    heading = headingMatch[1].length;
  }
  if (/^\s*>\s/u.test(line.text)) {
    blockquote = true;
  }
  if (/^\s*[-*+]\s+\[[ xX]\]\s/u.test(line.text)) {
    taskList = true;
    bulletList = true;
  } else if (/^\s*[-*+]\s/u.test(line.text)) {
    bulletList = true;
  } else if (/^\s*\d+\.\s/u.test(line.text)) {
    orderedList = true;
  }

  let node = syntaxTree(state).resolveInner(pos, -1);
  for (let depth = 0; depth < 12; depth += 1) {
    switch (node.name) {
      case "StrongEmphasis":
        strong = true;
        break;
      case "Emphasis":
        emphasis = true;
        break;
      case "Strikethrough":
        strikethrough = true;
        break;
      case "InlineCode":
        inlineCode = true;
        break;
      default:
        break;
    }
    if (node.parent === null) {
      break;
    }
    node = node.parent;
  }

  return {
    strong,
    emphasis,
    strikethrough,
    inlineCode,
    heading,
    bulletList,
    orderedList,
    taskList,
    blockquote,
  };
}

/** Toggle task checkbox marker on the current line. */
export function toggleTaskMarker(
  view: EditorView,
  lineFrom: number,
): TransactionSpec | null {
  const line = view.state.doc.lineAt(lineFrom);
  const unchecked = /^(\s*[-*+]\s+)\[ \](\s)/u.exec(line.text);
  if (unchecked !== null) {
    const start = line.from + (unchecked[1]?.length ?? 0);
    return {
      changes: { from: start, to: start + 3, insert: "[x]" },
    };
  }
  const checked = /^(\s*[-*+]\s+)\[x\](\s)/iu.exec(line.text);
  if (checked !== null) {
    const start = line.from + (checked[1]?.length ?? 0);
    return {
      changes: { from: start, to: start + 3, insert: "[ ]" },
    };
  }
  return null;
}
