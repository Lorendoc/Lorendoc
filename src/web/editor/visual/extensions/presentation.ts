import { Decoration, EditorView, keymap, WidgetType } from "@codemirror/view";
import type { EditorState, Range } from "@codemirror/state";
import { blocks, editBlockSource, sourceRange, replaceBlock } from "./blocks";
import { CalloutHeader, isCallout } from "./callouts";
import { ContainerHeader } from "./containerHeader";
import { activeIndex, items } from "./groups";
import type { Container } from "../../../../shared/markdown/extensions/index.js";
import "./styles.css";

class DoneEditing extends WidgetType {
  toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.className = "cm-md-code-done";
    button.type = "button";
    button.textContent = "Done editing Markdown";
    button.addEventListener("click", () => {
      const range = sourceRange(view.state);
      const block = blocks(view.state.doc).find(
        (n) => n.opening.from === range?.from,
      );
      view.dispatch({
        effects: editBlockSource.of(null),
        ...(block ? { selection: { anchor: block.body.from } } : {}),
      });
      view.focus();
    });
    return button;
  }
}

function visibleBlocks(state: EditorState) {
  const raw = sourceRange(state);
  return blocks(state.doc).filter(
    (n) => !raw || n.opening.from < raw.from || n.opening.from > raw.to,
  );
}

function layout(state: EditorState) {
  const { doc } = state;
  const hidden: { from: number; to: number }[] = [];
  const parents = new Map<Container, Container>();
  const headers: { node: Container; index: number }[] = [];
  for (const node of visibleBlocks(state)) {
    if (node.name === "cards")
      for (const child of node.children)
        if (child.type === "extension") parents.set(child, node);
    if (node.name === "tab") continue;
    let index = 0;
    if (node.name === "tabs" || node.name === "code-tabs") {
      const panels = items(doc, node);
      index = activeIndex(state, node, panels);
      const panel = panels[index];
      if (!panel) continue;
      const content =
        "name" in panel.node
          ? panel.node.body
          : { from: panel.from, to: panel.to + 1 };
      if (content.from > node.body.from)
        hidden.push({ from: node.body.from, to: content.from });
      if (content.to < node.body.to)
        hidden.push({ from: content.to, to: node.body.to });
    }
    headers.push({ node, index });
  }
  return { hidden, parents, headers };
}

export function decorateBlocks(state: EditorState, deco: Range<Decoration>[]) {
  const { doc } = state;
  const skip = new Set<number>();
  const source = sourceRange(state);
  if (source) {
    const line = doc.lineAt(source.from);
    deco.push(
      Decoration.widget({
        widget: new DoneEditing(),
        block: true,
        side: -1,
      }).range(line.from),
    );
    for (let n = line.number; n <= doc.lineAt(source.to).number; n++)
      skip.add(n);
  }
  const { hidden, parents, headers } = layout(state);
  for (const range of hidden) {
    for (
      let i = doc.lineAt(range.from).number;
      i < doc.lineAt(range.to).number;
      i++
    ) {
      const line = doc.line(i);
      skip.add(i);
      if (line.length)
        deco.push(Decoration.replace({}).range(line.from, line.to));
      deco.push(Decoration.line({ class: "cm-md-collapsed" }).range(line.from));
    }
  }
  for (const { node, index } of headers) {
    const first = doc.lineAt(node.opening.from),
      last = doc.lineAt(node.closing.from);
    if (skip.has(first.number)) continue;
    skip.add(first.number);
    skip.add(last.number);
    if (!isCallout(node)) {
      deco.push(
        Decoration.line({ class: "cm-container-start" }).range(first.from),
      );
      deco.push(
        Decoration.replace({
          widget: new ContainerHeader(node, index, parents.get(node)),
        }).range(first.from, first.to),
      );
      for (let i = first.number + 1; i < last.number; i++) {
        if (!skip.has(i))
          deco.push(
            Decoration.line({ class: "cm-container-body" }).range(
              doc.line(i).from,
            ),
          );
      }
      deco.push(Decoration.replace({}).range(last.from, last.to));
      deco.push(Decoration.line({ class: "cm-md-collapsed" }).range(last.from));
      continue;
    }
    const cls = "cm-callout ld-callout-" + node.name;
    deco.push(
      Decoration.line({ class: cls + " cm-callout-start" }).range(first.from),
    );
    deco.push(
      Decoration.replace({
        widget: new CalloutHeader(
          node.opening.from,
          node.name,
          node.label ?? "",
        ),
      }).range(first.from, first.to),
    );
    for (let i = first.number + 1; i < last.number; i++) {
      deco.push(
        Decoration.line({
          class: cls + (i === last.number - 1 ? " cm-callout-end" : ""),
        }).range(doc.line(i).from),
      );
    }
    deco.push(Decoration.replace({}).range(last.from, last.to));
    deco.push(Decoration.line({ class: "cm-md-collapsed" }).range(last.from));
  }
  return skip;
}

function boundary(view: EditorView, direction: -1 | 1) {
  const { doc, selection } = view.state;
  const { head, empty } = selection.main;
  if (!empty) return false;
  return visibleBlocks(view.state).some((n) =>
    direction < 0
      ? head === n.body.from ||
        head === n.closing.to + 1 ||
        head === n.closing.to
      : head === n.body.to - 1 ||
        head === doc.lineAt(n.opening.from).from - 1 ||
        head === n.opening.from,
  );
}

export const blockKeys = keymap.of([
  { key: "Backspace", run: (view) => boundary(view, -1) },
  { key: "Delete", run: (view) => boundary(view, 1) },
  {
    key: "ArrowDown",
    run: (view) => {
      const { doc, selection } = view.state;
      const node = visibleBlocks(view.state).find(
        (n) =>
          n.closing.to === doc.length &&
          selection.main.empty &&
          selection.main.head === n.body.to - 1,
      );
      if (!node) return false;
      replaceBlock(
        view,
        { from: doc.length, to: doc.length },
        "\n",
        doc.length + 1,
      );
      return true;
    },
  },
]);

export const atomicBlocks = EditorView.atomicRanges.of((view) => {
  const ranges: Range<Decoration>[] = [];
  const doc = view.state.doc;
  const atom = Decoration.replace({});
  for (const range of layout(view.state).hidden)
    ranges.push(atom.range(range.from, range.to));
  for (const n of visibleBlocks(view.state)) {
    ranges.push(atom.range(doc.lineAt(n.opening.from).from, n.body.from));
    ranges.push(atom.range(n.body.to - 1, n.closing.to));
  }
  return Decoration.set(ranges, true);
});
