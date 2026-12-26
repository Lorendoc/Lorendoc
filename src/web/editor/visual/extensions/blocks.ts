import {
  StateEffect,
  StateField,
  type EditorState,
  type Text,
} from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import type { RootContent } from "mdast";
import {
  parseExtensions,
  type Container,
  type Fence,
  type Range,
} from "../../../../shared/markdown/extensions/index.js";

// Parser offsets must refer to CodeMirror's line-normalized document.
const cache = new WeakMap<
  Text,
  { containers: Container[]; fences: Map<number, Fence> }
>();
function indexDocument(doc: Text) {
  const cached = cache.get(doc);
  if (cached) return cached;
  const result: Container[] = [];
  const source = doc.toString();
  function visit(nodes: RootContent[]) {
    for (const node of nodes) {
      if (node.type === "extension") result.push(node);
      if ("children" in node) visit(node.children);
    }
  }
  const fences = new Map<number, Fence>();
  if (/:::|```|~~~/u.test(source)) {
    const parsed = parseExtensions(source);
    visit(parsed.tree.children);
    for (const fence of parsed.fences) fences.set(fence.opening.from, fence);
  }
  const index = { containers: result, fences };
  cache.set(doc, index);
  return index;
}

export function blocks(doc: Text) {
  return indexDocument(doc).containers;
}
export function fenceAt(doc: Text, from: number) {
  return indexDocument(doc).fences.get(from);
}

export const editBlockSource = StateEffect.define<Range | null>();
export const blockSource = StateField.define<Range | null>({
  create: () => null,
  update(range, tr) {
    for (const effect of tr.effects)
      if (effect.is(editBlockSource)) return effect.value;
    if (!range) return null;
    const from = tr.changes.mapPos(range.from, -1);
    const to = tr.changes.mapPos(range.to, 1);
    return from < to ? { from, to } : null;
  },
});

export function sourceRange(state: EditorState) {
  return state.field(blockSource, false) ?? null;
}

export function replaceBlock(
  view: EditorView,
  range: Range,
  insert: string,
  anchor = range.from,
  head = anchor,
) {
  view.dispatch({
    changes: { ...range, insert },
    selection: { anchor, head },
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
  });
  view.focus();
}

export function blockAction(
  view: EditorView,
  node: Container,
  action: "source" | "duplicate" | "delete" | "unwrap",
) {
  const doc = view.state.doc;
  const start = doc.lineAt(node.opening.from);
  const end = doc.lineAt(node.closing.from);
  const from = start.from,
    to = end.to;
  if (action === "source") {
    view.dispatch({
      effects: editBlockSource.of({ from, to }),
      selection: { anchor: node.opening.to },
      scrollIntoView: true,
    });
    view.focus();
    return;
  }
  if (action === "duplicate") {
    const copy = doc.sliceString(from, to);
    replaceBlock(
      view,
      { from: to, to },
      "\n\n" + copy,
      to + 2 + node.body.from - from,
    );
    return;
  }
  if (action === "unwrap") {
    const content = doc
      .sliceString(node.body.from, node.body.to)
      .replace(/\n$/u, "");
    replaceBlock(view, { from, to }, content);
    return;
  }
  const stop = Math.min(doc.length, to + 1);
  replaceBlock(view, { from, to: stop }, "");
}
