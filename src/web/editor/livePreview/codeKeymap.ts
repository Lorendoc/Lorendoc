import { syntaxTree } from "@codemirror/language";
import { keymap, type EditorView, type KeyBinding } from "@codemirror/view";

import { resolveCodeCaptionRegion } from "./codeBlockOps";

function fencedCodeAt(view: EditorView, pos: number) {
  let node = syntaxTree(view.state).resolveInner(pos, -1);
  for (let depth = 0; depth < 12; depth += 1) {
    if (node.name === "FencedCode") {
      return node;
    }
    if (node.parent === null) {
      break;
    }
    node = node.parent;
  }
  return null;
}

/**
 * When the caret is on the last lines of a fenced code block and nothing
 * useful follows the whole caption bundle, insert/move to a blank line after.
 */
export function exitCodeBlockDown(view: EditorView): boolean {
  const { state } = view;
  const head = state.selection.main.head;
  const fence = fencedCodeAt(view, head);
  if (fence === null) {
    return false;
  }

  const caretLine = state.doc.lineAt(head);
  const blockEndLine = state.doc.lineAt(Math.max(fence.from, fence.to - 1));
  if (caretLine.number < blockEndLine.number - 1) {
    return false;
  }

  const region = resolveCodeCaptionRegion(state.doc, fence.from);
  const after = region?.bundleTo ?? fence.to;

  if (after < state.doc.length) {
    if (state.doc.sliceString(after, after + 1) === "\n") {
      const nextPos = after + 1;
      if (nextPos < state.doc.length) {
        const nextLine = state.doc.lineAt(nextPos);
        if (nextLine.text.trim().length > 0) {
          return false;
        }
      }
      view.dispatch({
        selection: { anchor: nextPos },
        scrollIntoView: true,
      });
      return true;
    }
    return false;
  }

  view.dispatch({
    changes: { from: after, to: after, insert: "\n" },
    selection: { anchor: after + 1 },
    scrollIntoView: true,
  });
  return true;
}

export function createCodeKeymap(): KeyBinding[] {
  return [
    {
      key: "ArrowDown",
      run: exitCodeBlockDown,
    },
    {
      key: "Enter",
      run: (view) => {
        const head = view.state.selection.main.head;
        const fence = fencedCodeAt(view, head);
        if (fence === null) {
          return false;
        }
        const line = view.state.doc.lineAt(head);
        const closing = view.state.doc.lineAt(
          Math.max(fence.from, fence.to - 1),
        );
        if (line.number === closing.number || head >= fence.to - 1) {
          return exitCodeBlockDown(view);
        }
        if (
          line.number === closing.number - 1 &&
          line.text.trim().length === 0
        ) {
          return exitCodeBlockDown(view);
        }
        return false;
      },
    },
  ];
}

export function codeKeymapExtension() {
  return keymap.of(createCodeKeymap());
}
