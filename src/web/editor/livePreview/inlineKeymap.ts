import { syntaxTree } from "@codemirror/language";
import { findClusterBreak, type EditorState } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";

type Node = ReturnType<typeof syntaxTree>["topNode"];

function bounds(node: Node) {
  if (node.name === "Link") {
    const [open, close, destination, end] = node.getChildren("LinkMark");
    if (!open || !close || !destination || !end || open.to === close.from)
      return null;
    return { start: open.to, end: close.from };
  }
  if (
    !["Emphasis", "StrongEmphasis", "Strikethrough", "InlineCode"].includes(
      node.name,
    )
  )
    return null;
  const open = node.firstChild;
  const close = node.lastChild;
  return open && close && open.to < close.from
    ? { start: open.to, end: close.from }
    : null;
}

// Nested styles and inline code can share the same visible edges.
export function inlineAt(state: EditorState, pos: number, side: -1 | 1) {
  let node = syntaxTree(state).resolveInner(pos, side);
  while (node.parent && !bounds(node)) node = node.parent;
  const inner = bounds(node);
  if (!inner) return null;
  let { from, to } = node;
  for (let parent = node.parent; parent; parent = parent.parent) {
    const outer = bounds(parent);
    if (!outer || outer.start !== from || outer.end !== to) break;
    from = parent.from;
    to = parent.to;
  }
  let { start, end } = inner;
  for (
    let child = node.firstChild?.nextSibling;
    child;
    child = child.firstChild?.nextSibling
  ) {
    if (child.from !== start || child.to !== end) break;
    const nested = bounds(child);
    if (!nested) break;
    ({ start, end } = nested);
  }
  return { from, to, start, end };
}

// Skip hidden delimiters before taking a single visible character step.
function step(state: EditorState, pos: number, side: -1 | 1) {
  let at = pos;
  for (let i = 0; i < 2; i++) {
    const span = inlineAt(state, at, side);
    if (!span) break;
    if (at >= span.end) at = side === 1 ? span.to : span.end;
    else if (at <= span.start) at = side === 1 ? span.start : span.from;
    else break;
  }
  if (at === pos) return null;
  const line = state.doc.lineAt(at);
  const offset = findClusterBreak(line.text, at - line.from, side === 1);
  const next = line.from + offset;
  const target =
    next === at ? Math.max(0, Math.min(state.doc.length, at + side)) : next;
  return { at, target };
}

function move(view: EditorView, side: -1 | 1, extend: boolean) {
  const { main, ranges } = view.state.selection;
  if (ranges.length !== 1 || (!extend && !main.empty)) return false;
  const next = step(view.state, main.head, side);
  if (!next) return false;
  view.dispatch({
    selection: {
      anchor: extend ? main.anchor : next.target,
      head: next.target,
    },
    scrollIntoView: true,
    userEvent: "select",
  });
  return true;
}

function erase(view: EditorView, side: -1 | 1) {
  const { state } = view;
  const { main, ranges } = state.selection;
  if (ranges.length !== 1 || state.readOnly) return false;
  let { from, to } = main;
  if (main.empty) {
    const next = step(state, main.head, side);
    if (next) {
      from = Math.min(next.at, next.target);
      to = Math.max(next.at, next.target);
      if (from === to) return true;
    } else {
      // Let CodeMirror handle ordinary deletion unless this is the last letter.
      const span = inlineAt(state, main.head, side);
      if (!span || main.head !== (side === 1 ? span.start : span.end))
        return false;
      const label = state.sliceDoc(span.start, span.end);
      if (findClusterBreak(label, 0) !== label.length) return false;
      from = span.start;
      to = span.end;
    }
  }
  const left = inlineAt(state, from, 1);
  const right = inlineAt(state, to, -1);
  // A selection may start outside the opening or closing delimiters.
  // Retain both delimiters when any visible part of the label survives.
  if (left && from <= left.start && to >= left.end) from = left.from;
  if (right && to >= right.end && from <= right.start) to = right.to;
  const suffix =
    left && from > left.start && to >= left.to
      ? state.sliceDoc(left.end, left.to)
      : "";
  const prefix =
    right && from <= right.from && to < right.end
      ? state.sliceDoc(right.from, right.start)
      : "";
  if (!main.empty && from === main.from && to === main.to && !suffix && !prefix)
    return false;
  view.dispatch({
    changes: { from, to, insert: suffix + prefix },
    selection: { anchor: from + suffix.length },
    userEvent: main.empty
      ? side === 1
        ? "delete.forward"
        : "delete.backward"
      : "delete.selection",
    scrollIntoView: true,
  });
  return true;
}

export const inlineKeymap = keymap.of([
  { key: "Backspace", run: (view) => erase(view, -1) },
  { key: "Delete", run: (view) => erase(view, 1) },
  {
    key: "ArrowLeft",
    run: (view) => move(view, -1, false),
    shift: (view) => move(view, -1, true),
  },
  {
    key: "ArrowRight",
    run: (view) => move(view, 1, false),
    shift: (view) => move(view, 1, true),
  },
]);
