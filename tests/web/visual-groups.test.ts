/** @vitest-environment happy-dom */
import { afterEach, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { history, undo, redo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import {
  duplicateCodeBlock,
  deleteCodeBlock,
} from "../../src/web/editor/livePreview/codeBlockOps";
import { createLivePreview } from "../../src/web/editor/livePreview/decorations";
import {
  blocks,
  blockAction,
} from "../../src/web/editor/visual/extensions/blocks";
import {
  items,
  changeItems,
  editSettings,
  insertContainer,
  templates,
} from "../../src/web/editor/visual/extensions/groups";

let view: EditorView;
function setup(doc: string) {
  view = new EditorView({
    doc,
    parent: document.body,
    extensions: [
      history(),
      markdown(),
      createLivePreview({ resolveImageSrc: (s) => s }),
    ],
  });
  vi.spyOn(view, "focus").mockImplementation(() => undefined);
}
function first() {
  const n = blocks(view.state.doc)[0];
  if (!n) throw Error("Missing block");
  return n;
}
function item(index = 0) {
  const entry = items(view.state.doc, first())[index];
  if (!entry) throw Error("Missing item");
  return entry;
}
function click(label: string) {
  const target = view.dom.querySelector<HTMLButtonElement>(
    '[aria-label="' + label + '"]',
  );
  if (!target) throw Error("Missing " + label);
  target.click();
}
const text = () => view.state.doc.toString();
const visible = () => view.contentDOM.textContent;
afterEach(() => {
  view.destroy();
  document.body.replaceChildren();
});
it.each(Object.keys(templates) as (keyof typeof templates)[])(
  "inserts %s in one step and exposes source",
  (kind) => {
    setup("Before");
    expect(insertContainer(view, kind)).toBe(true);
    expect(first().name).toBe(kind);
    expect(visible()).not.toContain(":::");
    blockAction(view, first(), "source");
    expect(visible()).toContain(":::" + kind);
    view.dom.querySelector<HTMLButtonElement>(".cm-md-code-done")?.click();
    expect(visible()).not.toContain(":::");
    undo(view);
    expect(text()).toBe("Before");
  },
);
it("switches nested content without a history entry and edits the active body", () => {
  const source =
    ":::::tabs\n::::tab[Win]\nFirst body\n::::\n::::tab[Linux]\n:::tip\nSecond body\n:::\n::::\n:::::";
  setup(source);
  expect(visible()).not.toContain("Second body");
  click("Linux");
  expect(visible()).toContain("Second body");
  expect(visible()).not.toContain("First body");
  expect(view.dom.querySelector(".cm-callout-header")).toBeTruthy();
  expect(text()).toBe(source);
  expect(undo(view)).toBe(false);
  view.dispatch({
    changes: { from: text().indexOf("Second body"), insert: "Hello " },
  });
  expect(visible()).toContain("Hello Second body");
  click("Win");
  expect(visible()).not.toContain("Hello Second body");
});
it.each(["tabs", "code-tabs", "cards"] as const)(
  "moves, duplicates, adds and removes %s children",
  (kind) => {
    const s = templates[kind];
    setup(s);
    const label = item().label;
    for (const op of ["next", "add", "duplicate", "delete"] as const) {
      expect(changeItems(view, first(), 0, op)).toBe(true);
      if (op === "next" || op === "duplicate")
        expect(item(1).label).toBe(label);
      if (op === "delete")
        expect(changeItems(view, first(), 0, "delete")).toBe(false);
      expect(undo(view)).toBe(true);
      expect(text()).toBe(s);
    }
  },
);
it("moves code and rich Phase 06 captions as a unit and only patches the tab token", () => {
  const bundle =
    '%% title\n**Legacy**\n\n~~~js tab="JS"  lineNumbers foo="keep"\nx\n~~~\n\n%% description\nAbout X\n%% /description';
  const other = "~~~python\ny\n~~~";
  const s = ":::code-tabs\n" + bundle + "\n\n" + other + "\n:::";
  setup(s);
  click("python");
  expect(visible()).not.toContain("Legacy");
  expect(changeItems(view, first(), 0, "next")).toBe(true);
  expect(text()).toBe(":::code-tabs\n" + other + "\n\n" + bundle + "\n:::");
  expect(editSettings(view, item(1).node, { label: 'A "B"' })).toBe(true);
  expect(item(1).label).toBe('A "B"');
  expect(text()).toContain('  lineNumbers foo="keep"');
  undo(view);
  undo(view);
  expect(text()).toBe(s);
});
it("edits escaped titles and preserves unknown card attributes, spaces and sibling content", () => {
  const s =
    '::::cards{columns=2 other="keep"}\n:::card[One]{href="a"  extra="x"}  \n**Body**\n:::\n::::';
  setup(s);
  expect(
    editSettings(view, item().node, {
      label: "A]",
      icon: "book",
      href: "./main.md",
    }),
  ).toBe(true);
  expect(text()).toBe(
    s.replace(
      '[One]{href="a"  extra="x"}',
      '[A\\]]{href="./main.md"  extra="x" icon="book"}',
    ),
  );
  undo(view);
  expect(text()).toBe(s);
  expect(editSettings(view, first(), { columns: 5 })).toBe(false);
  expect(editSettings(view, first(), { columns: 4 })).toBe(true);
  expect(text()).toBe(s.replace("columns=2", "columns=4"));
});
it("edits accordion title and initial state as one change", () => {
  const s = ":::accordion[Title]  \nBody\n:::";
  setup(s);
  click("Edit accordion");
  const title = document.querySelector<HTMLInputElement>("dialog input");
  const open = document.querySelector<HTMLInputElement>(
    'dialog input[type="checkbox"]',
  );
  if (!title || !open) throw Error("Missing settings");
  title.value = "FAQ";
  open.checked = true;
  document
    .querySelector("form")
    ?.dispatchEvent(new Event("submit", { cancelable: true }));
  expect(text()).toBe(s.replace("[Title]", "[FAQ]{open}"));
  undo(view);
  expect(text()).toBe(s);
  redo(view);
  expect(first().settings.open).toBe(true);
});
it("routes fence menu actions through the group and keeps the last panel", () => {
  const s = ":::code-tabs\n~~~js\nx\n~~~\n:::";
  setup(s);
  deleteCodeBlock(view, item().node.opening.from);
  expect(text()).toBe(s);
  duplicateCodeBlock(view, item().node.opening.from);
  expect(items(view.state.doc, first())).toHaveLength(2);
  deleteCodeBlock(view, item(1).node.opening.from);
  expect(items(view.state.doc, first())).toHaveLength(1);
  undo(view);
  undo(view);
  expect(text()).toBe(s);
});
it("renames a content tab without changing its body, selects by keyboard and adds a panel", () => {
  setup(templates.tabs);
  expect(editSettings(view, item().node, { label: "One]" })).toBe(true);
  expect(text()).toBe(templates.tabs.replace("First", "One\\]"));
  const button = view.dom.querySelector<HTMLButtonElement>(
    ".cm-container-tabs button",
  );
  button?.dispatchEvent(new KeyboardEvent("keydown", { key: "End" }));
  expect(view.dom.querySelector('[aria-pressed="true"]')?.textContent).toBe(
    "Second",
  );
  click("Add tab");
  expect(item(2).label).toBe("New tab");
  undo(view);
  undo(view);
  expect(text()).toBe(templates.tabs);
});
it("keeps malformed groups visible", () => {
  setup("::::tabs\n:::tab[Partial]\nText");
  expect(visible()).toContain("::::tabs");
  expect(view.dom.querySelector(".cm-container-header")).toBeNull();
});
