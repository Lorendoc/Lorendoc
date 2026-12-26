import { WidgetType, type EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import {
  calloutTitles,
  type CalloutKind,
  type Container,
} from "../../../../shared/markdown/extensions/index.js";
import { openFloatingMenu } from "../../ui/menu";
import { blocks, blockAction, replaceBlock } from "./blocks";

export type Callout = Container & { name: CalloutKind };
export function isCallout(n: Container): n is Callout {
  return Object.hasOwn(calloutTitles, n.name);
}
const kinds = Object.keys(calloutTitles) as CalloutKind[];

export function insertCallout(view: EditorView, kind: CalloutKind) {
  const { doc, selection } = view.state;
  const range = selection.main;
  const containing = blocks(doc).find(
    (n) =>
      n.opening.from <= range.from && range.to <= n.closing.to && isCallout(n),
  );
  const from =
    containing?.closing.to ??
    (range.empty ? doc.lineAt(range.from).to : range.from);
  const to = range.empty || containing ? from : range.to;
  const body = doc.sliceString(from, to) || "Text";
  const before = doc.sliceString(Math.max(0, from - 2), from);
  const after = doc.sliceString(to, Math.min(doc.length, to + 2));
  const prefix =
    !before || before === "\n\n" ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const suffix =
    !after || after === "\n\n" ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const opening = prefix + ":::" + kind + "\n";
  const insert = opening + body + "\n:::" + suffix;
  // Do not turn a fenced example or an incompatible selection into broken syntax.
  const candidate = view.state.changes({ from, to, insert }).apply(doc);
  const anchor = from + opening.length;
  if (
    !blocks(candidate).some(
      (n) =>
        n.name === kind &&
        n.body.from === anchor &&
        n.body.to === anchor + body.length + 1,
    )
  )
    return false;
  replaceBlock(view, { from, to }, insert, anchor, anchor + body.length);
  return true;
}

export function calloutMenu(view: EditorView, anchor: HTMLElement) {
  openFloatingMenu(
    anchor,
    kinds.map((kind) => ({
      label: calloutTitles[kind],
      run: () => {
        insertCallout(view, kind);
      },
    })),
    { align: "start" },
  );
}

function current(view: EditorView, from: number) {
  return blocks(view.state.doc).find(
    (n): n is Callout => n.opening.from === from && isCallout(n),
  );
}
function nameRange(view: EditorView, node: Callout) {
  const width =
    view.state.doc
      .sliceString(node.opening.from, node.opening.to)
      .match(/^:+/u)?.[0].length ?? 3;
  const from = node.opening.from + width;
  return { from, to: from + node.name.length };
}
export function rename(view: EditorView, node: Callout, title: string) {
  const at = nameRange(view, node).to;
  const label = node.labelRange;
  const escaped = title.replace(/[\\\]]/gu, "\\$&");
  const insert = title ? "[" + escaped + "]" : "";
  const from = label ? label.from - 1 : at;
  const to = label ? label.to + 1 : at;
  if (view.state.doc.sliceString(from, to) === insert) return;
  view.dispatch({ changes: { from, to, insert }, userEvent: "input.type" });
}

export class CalloutHeader extends WidgetType {
  constructor(
    readonly from: number,
    readonly kind: CalloutKind,
    readonly title: string,
  ) {
    super();
  }
  override eq(other: CalloutHeader) {
    return (
      this.from === other.from &&
      this.kind === other.kind &&
      this.title === other.title
    );
  }
  override updateDOM(dom: HTMLElement) {
    if (dom.dataset.from !== String(this.from)) return false;
    const input = dom.querySelector("input");
    const select = dom.querySelector("select");
    if (!input || !select) return false;
    if (input.value !== this.title) input.value = this.title;
    select.value = this.kind;
    return true;
  }
  toDOM(view: EditorView) {
    const root = document.createElement("span");
    root.className = "cm-callout-header";
    root.dataset.from = String(this.from);
    root.contentEditable = "false";
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Callout type");
    for (const kind of kinds) {
      const option = document.createElement("option");
      option.value = kind;
      option.textContent = calloutTitles[kind];
      select.append(option);
    }
    select.value = this.kind;
    select.addEventListener("change", () => {
      const n = current(view, this.from);
      if (!n || !Object.hasOwn(calloutTitles, select.value)) return;
      view.dispatch({
        changes: { ...nameRange(view, n), insert: select.value },
        annotations: isolateHistory.of("full"),
      });
    });
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Callout title");
    input.placeholder = "Add title";
    input.value = this.title;
    input.addEventListener("input", () => {
      const n = current(view, this.from);
      if (n) rename(view, n, input.value);
    });
    input.addEventListener("keydown", (event) => {
      if (event.isComposing || event.key !== "Enter") return;
      event.preventDefault();
      const n = current(view, this.from);
      if (!n) return;
      if (n.body.from === n.body.to)
        replaceBlock(view, { from: n.body.from, to: n.body.from }, "\n");
      else {
        view.dispatch({ selection: { anchor: n.body.from } });
        view.focus();
      }
    });
    const more = document.createElement("button");
    more.type = "button";
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-label", "Callout options");
    more.textContent = "⋯";
    more.addEventListener("click", () => {
      const run = (action: Parameters<typeof blockAction>[2]) => () => {
        const n = current(view, this.from);
        if (n) blockAction(view, n, action);
      };
      openFloatingMenu(more, [
        { label: "Edit Markdown", run: run("source") },
        { label: "Duplicate", run: run("duplicate") },
        { label: "Unwrap", run: run("unwrap") },
        { kind: "separator" },
        { label: "Delete", danger: true, run: run("delete") },
      ]);
    });
    root.append(select, input, more);
    return root;
  }
}
