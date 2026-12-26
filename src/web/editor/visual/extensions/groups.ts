import {
  StateEffect,
  StateField,
  type EditorState,
  type Text,
} from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import type {
  Container,
  Fence,
  Range,
} from "../../../../shared/markdown/extensions/index.js";
import { blocks, fenceAt, replaceBlock } from "./blocks";

export const selectPanel = StateEffect.define<{
  from: number;
  index: number;
}>();
export const panelSelection = StateField.define<Map<number, number>>({
  create: () => new Map(),
  update(value, tr) {
    let next = value;
    if (tr.docChanged) {
      next = new Map();
      for (const [from, index] of value) {
        const pos = tr.changes.mapPos(from, 1);
        if (pos < tr.newDoc.length) next.set(pos, index);
      }
    }
    for (const effect of tr.effects)
      if (effect.is(selectPanel)) {
        next = new Map(next);
        next.set(effect.value.from, effect.value.index);
      }
    return next;
  },
});
export type Item = Range & {
  label: string;
  node: Container | Fence;
  anchor: number;
};
export function items(doc: Text, group: Container) {
  const result: Item[] = [];
  let title: number | undefined;
  for (const child of group.children) {
    if (child.type === "extension") {
      result.push({
        from: child.opening.from,
        to: child.closing.to,
        label: child.label ?? "",
        node: child,
        anchor: child.body.from,
      });
    } else if (group.name === "code-tabs") {
      const from = child.position?.start.offset;
      if (from === undefined) continue;
      if (child.type === "code") {
        const fence = fenceAt(doc, from);
        if (!fence?.closing) return [];
        result.push({
          from: title ?? from,
          to: fence.closing.to,
          label:
            fence.tab?.trim() ||
            child.lang ||
            "Code " + String(result.length + 1),
          node: fence,
          anchor: fence.body.from,
        });
        title = undefined;
      } else if (doc.lineAt(from).text.startsWith("%% title")) title = from;
      else if (title === undefined) {
        const last = result.at(-1);
        if (last) last.to = child.position?.end.offset ?? last.to;
      }
    }
  }
  return result;
}
export function activeIndex(
  state: EditorState,
  group: Container,
  panels: Item[],
) {
  return Math.min(
    panels.length - 1,
    state.field(panelSelection, false)?.get(group.opening.from) ?? 0,
  );
}
export function choose(view: EditorView, group: Container, index: number) {
  const item = items(view.state.doc, group)[index];
  if (!item) return;
  view.dispatch({
    effects: selectPanel.of({ from: group.opening.from, index }),
    selection: { anchor: item.anchor },
  });
}
export type Operation = "add" | "duplicate" | "delete" | "previous" | "next";
export function codePanelAction(
  view: EditorView,
  from: number,
  action: "duplicate" | "delete",
) {
  const { doc } = view.state;
  const group = blocks(doc).find(
    (n) => n.name === "code-tabs" && n.body.from <= from && from < n.body.to,
  );
  if (!group) return false;
  const index = items(doc, group).findIndex(
    (p) => p.node.opening.from === from,
  );
  if (index >= 0) changeItems(view, group, index, action);
  return true;
}
export function changeItems(
  view: EditorView,
  group: Container,
  index: number,
  action: Operation,
) {
  const { doc } = view.state;
  if (!blocks(doc).includes(group)) return false;
  const list = items(doc, group);
  const item = list[index];
  if (!item) return false;
  const slice = (p: Item) => doc.sliceString(p.from, p.to);
  let changes: { from: number; to: number; insert: string }[];
  let selected = index;
  if (action === "add" || action === "duplicate") {
    const width =
      doc.lineAt(group.opening.from).text.match(/^:+/u)?.[0].length ?? 4;
    const marker = ":".repeat(Math.max(3, width - 1));
    const fresh =
      group.name === "code-tabs"
        ? '```plaintext tab="New tab"\nCode\n```'
        : marker +
          (group.name === "cards" ? "card[New card]" : "tab[New tab]") +
          "\nText\n" +
          marker;
    const insert = action === "duplicate" ? slice(item) : fresh;
    changes = [{ from: item.to, to: item.to, insert: "\n\n" + insert }];
    selected++;
  } else if (action === "delete") {
    if (list.length === 1) return false;
    changes = [
      { from: item.from, to: Math.min(item.to + 1, group.body.to), insert: "" },
    ];
    selected = Math.min(index, list.length - 2);
  } else {
    selected += action === "previous" ? -1 : 1;
    const other = list[selected];
    if (!other) return false;
    changes = [
      { from: item.from, to: item.to, insert: slice(other) },
      { from: other.from, to: other.to, insert: slice(item) },
    ].sort((a, b) => a.from - b.from);
  }
  const changeSet = view.state.changes(changes);
  const candidate = changeSet.apply(doc);
  const updated = blocks(candidate).find(
    (n) => n.opening.from === group.opening.from && n.name === group.name,
  );
  const target = updated && items(candidate, updated)[selected];
  if (!target) return false;
  view.dispatch({
    changes: changeSet,
    selection: { anchor: target.anchor },
    effects: selectPanel.of({ from: group.opening.from, index: selected }),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export type Settings = {
  label?: string;
  href?: string;
  icon?: string;
  columns?: number;
  open?: boolean;
};
export function editSettings(
  view: EditorView,
  node: Container | Fence,
  settings: Settings,
) {
  const { doc } = view.state;
  const { from, to } = node.opening;
  const container = "name" in node;
  if (container ? !blocks(doc).includes(node) : fenceAt(doc, from) !== node)
    return false;
  const changes: { from: number; to: number; insert: string }[] = [];
  const additions: string[] = [];
  for (const [field, value] of Object.entries(settings)) {
    if (typeof value === "string" && /[\r\n]/u.test(value)) return false;
    if (field === "label") {
      if (typeof value !== "string" || !value.trim()) return false;
      if (container) {
        if (node.labelRange && value !== node.label)
          changes.push({
            ...node.labelRange,
            insert: value.replace(/[\\\]]/gu, "\\$&"),
          });
        continue;
      }
      if (value.includes("`") && doc.sliceString(from, from + 1) === "`")
        return false;
    }
    const key = field === "label" ? "tab" : field;
    if (key === "columns" && ![1, 2, 3, 4].includes(Number(value)))
      return false;
    const current = container ? node.settings[key] : node.tab;
    if (value === (current ?? "")) continue;
    const token = !value
      ? ""
      : value === true
        ? key
        : key +
          "=" +
          (typeof value === "string"
            ? '"' + value.replace(/["\\]/gu, "\\$&") + '"'
            : String(value));
    const attrs = node.attributes.filter((a) => a.key === key);
    if (
      container &&
      !token &&
      node.attributes.length === 1 &&
      attrs.length === 1 &&
      (key === "open" || (!settings.href && !settings.icon))
    ) {
      const line = doc.sliceString(from, to);
      const start = line.indexOf("{", (node.labelRange?.to ?? from) - from);
      if (start >= 0) {
        changes.push({
          from: from + start,
          to: from + line.lastIndexOf("}") + 1,
          insert: "",
        });
        continue;
      }
    }
    if (!attrs.length && token) additions.push(token);
    attrs.forEach((a, i) =>
      changes.push({ from: a.from, to: a.to, insert: i === 0 ? token : "" }),
    );
  }
  if (additions.length) {
    const line = doc.sliceString(from, to).trimEnd();
    const end = from + line.length;
    const added = additions.join(" ");
    if (!container)
      changes.push({
        from: end,
        to: end,
        insert: (node.node.lang ? " " : "plaintext ") + added,
      });
    else if (line.endsWith("}"))
      changes.push({
        from: end - 1,
        to: end - 1,
        insert: (line.endsWith("{") ? "" : " ") + added,
      });
    else changes.push({ from: end, to: end, insert: "{" + added + "}" });
  }
  if (!changes.length) return true;
  const set = view.state.changes(changes.sort((a, b) => a.from - b.from));
  const candidate = set.apply(doc);
  if (
    container
      ? !blocks(candidate).some(
          (n) => n.opening.from === from && n.name === node.name,
        )
      : !fenceAt(candidate, from)
  )
    return false;
  view.dispatch({ changes: set, annotations: isolateHistory.of("full") });
  return true;
}

export const templates = {
  tabs: "::::tabs\n:::tab[First]\nText\n:::\n\n:::tab[Second]\nText\n:::\n::::",
  "code-tabs":
    ':::code-tabs\n```javascript tab="JavaScript"\nconsole.log("Hello");\n```\n\n```python tab="Python"\nprint("Hello")\n```\n:::',
  card: ":::card[Card]\nText\n:::",
  cards:
    "::::cards{columns=2}\n:::card[First]\nText\n:::\n\n:::card[Second]\nText\n:::\n::::",
  accordion: ":::accordion[Details]\nText\n:::",
};
export function insertContainer(
  view: EditorView,
  name: keyof typeof templates,
) {
  const { doc, selection } = view.state;
  const head = selection.main.head;
  const outer = blocks(doc).find(
    (n) => n.opening.from <= head && head <= n.closing.to,
  );
  const from = outer?.closing.to ?? doc.lineAt(head).to;
  const prefix = from ? "\n\n" : "";
  const insert = prefix + templates[name] + (from < doc.length ? "\n" : "");
  const candidate = view.state.changes({ from, insert }).apply(doc);
  const node = blocks(candidate).find(
    (n) => n.name === name && n.opening.from === from + prefix.length,
  );
  if (!node) return false;
  const anchor = items(candidate, node)[0]?.anchor ?? node.body.from;
  replaceBlock(view, { from, to: from }, insert, anchor);
  return true;
}
