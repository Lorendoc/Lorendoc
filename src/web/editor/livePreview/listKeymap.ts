import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView, type KeyBinding } from "@codemirror/view";

const LIST_ITEM_PATTERN = /^(\s*)([-*+]\s+(?:\[[ xX]\]\s)?|\d+\.\s+)(.*)$/u;

function listPrefix(lineText: string): {
  indent: string;
  marker: string;
  content: string;
} | null {
  const match = LIST_ITEM_PATTERN.exec(lineText);
  if (match === null) {
    return null;
  }
  return {
    indent: match[1] ?? "",
    marker: match[2] ?? "",
    content: match[3] ?? "",
  };
}

function nextOrderedMarker(marker: string): string {
  const match = /^(\d+)\.\s$/u.exec(marker);
  if (match === null) {
    return marker;
  }
  return `${String(Number(match[1]) + 1)}. `;
}

function continueListItem(view: EditorView): boolean {
  const { state } = view;
  const selection = state.selection.main;
  if (!selection.empty) {
    return false;
  }
  const line = state.doc.lineAt(selection.head);
  const parsed = listPrefix(line.text);
  if (parsed === null) {
    return false;
  }

  if (parsed.content.trim().length === 0) {
    // Empty item: exit the list.
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: "" },
      selection: { anchor: line.from },
    });
    return true;
  }

  const marker = nextOrderedMarker(parsed.marker);
  const insert = `\n${parsed.indent}${marker}`;
  view.dispatch({
    changes: { from: selection.head, to: selection.head, insert },
    selection: { anchor: selection.head + insert.length },
  });
  return true;
}

function changeListIndent(view: EditorView, direction: 1 | -1): boolean {
  const { state } = view;
  const selection = state.selection.main;
  const line = state.doc.lineAt(selection.head);
  const parsed = listPrefix(line.text);
  if (parsed === null) {
    return false;
  }

  const nextIndent =
    direction > 0
      ? `${parsed.indent}  `
      : parsed.indent.length >= 2
        ? parsed.indent.slice(2)
        : null;
  if (nextIndent === null) {
    return true;
  }

  const next = `${nextIndent}${parsed.marker}${parsed.content}`;
  const delta = nextIndent.length - parsed.indent.length;
  view.dispatch({
    changes: { from: line.from, to: line.to, insert: next },
    selection: {
      anchor: Math.max(line.from, selection.head + delta),
    },
  });
  return true;
}

export function createListKeymap(): KeyBinding[] {
  return [
    {
      key: "Enter",
      run: continueListItem,
    },
    {
      key: "Tab",
      run: (view) => changeListIndent(view, 1),
    },
    {
      key: "Shift-Tab",
      run: (view) => changeListIndent(view, -1),
    },
  ];
}

export function listKeymapExtension() {
  return keymap.of(createListKeymap());
}

export function applyListIndentTransaction(
  state: EditorState,
  direction: 1 | -1,
): TransactionSpec | null {
  const selection = state.selection.main;
  const line = state.doc.lineAt(selection.head);
  const parsed = listPrefix(line.text);
  if (parsed === null) {
    return null;
  }
  const nextIndent =
    direction > 0
      ? `${parsed.indent}  `
      : parsed.indent.length >= 2
        ? parsed.indent.slice(2)
        : null;
  if (nextIndent === null) {
    return { selection: EditorSelection.cursor(selection.head) };
  }
  const next = `${nextIndent}${parsed.marker}${parsed.content}`;
  const changes: ChangeSpec = { from: line.from, to: line.to, insert: next };
  const delta = nextIndent.length - parsed.indent.length;
  return {
    changes,
    selection: EditorSelection.cursor(
      Math.max(line.from, selection.head + delta),
    ),
  };
}
