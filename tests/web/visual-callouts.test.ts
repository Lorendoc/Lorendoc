/** @vitest-environment happy-dom */
import { describe, it, expect, afterEach, vi } from "vitest";
import { EditorState, Compartment } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { history, undo, redo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { createLivePreview } from "../../src/web/editor/livePreview/decorations";
import {
  blocks,
  blockAction,
  sourceRange,
} from "../../src/web/editor/visual/extensions/blocks";
import { insertCallout } from "../../src/web/editor/visual/extensions/callouts";
import { extractHeadingsFromMarkdown } from "../../src/web/editor/visual/extractHeadings";
import { calloutTitles } from "../../src/shared/markdown/extensions/index";

const visual = () => createLivePreview({ resolveImageSrc: (src) => src });
const mode = new Compartment();
let view: EditorView;
function setup(doc: string) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [history(), markdown(), mode.of(visual())],
    }),
  });
  // happy-dom emits synchronous selectionchange during CodeMirror updates.
  vi.spyOn(view, "focus").mockImplementation(() => undefined);
}
const text = () => view.state.doc.toString();
function first() {
  const n = blocks(view.state.doc)[0];
  if (!n) throw Error("Missing extension");
  return n;
}
function control<T extends HTMLElement>(
  selector: string,
  type: new () => T,
): T {
  const el = view.dom.querySelector(selector);
  if (!(el instanceof type)) throw Error(selector);
  return el;
}
afterEach(() => {
  view.destroy();
  document.body.replaceChildren();
});

describe("visual extension blocks", () => {
  it("protects the first and last body boundaries and exits a trailing block", () => {
    const source = ":::info\nBody\n:::";
    setup(source);
    const press = (key: string) =>
      runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor");
    view.dispatch({ selection: { anchor: first().body.from } });
    expect(press("Backspace")).toBe(true);
    view.dispatch({ selection: { anchor: first().body.to - 1 } });
    expect(press("Delete")).toBe(true);
    expect(text()).toBe(source);
    expect(press("ArrowDown")).toBe(true);
    expect(text()).toBe(source + "\n");
    expect(view.state.selection.main.head).toBe(text().length);
  });
  it.each(Object.keys(calloutTitles))(
    "renders %s with editable Markdown and concealed markers",
    (kind) => {
      const s = ":::" + kind + "[Header]\nHello **world**\n:::";
      setup(s);
      expect(
        control(".cm-callout-header select", HTMLSelectElement).value,
      ).toBe(kind);
      expect(control(".cm-callout-header input", HTMLInputElement).value).toBe(
        "Header",
      );
      expect(view.contentDOM.textContent).not.toContain(":::");
      expect(control(".cm-md-strong", HTMLElement).textContent).toContain(
        "world",
      );
      expect(text()).toBe(s);
    },
  );
  it("updates type and escaped title without rewriting attributes or body", () => {
    const s = 'Before\n\n::::tip[A]{unknown="keep"}  \nBody\n::::\n\nAfter';
    setup(s);
    const type = control(".cm-callout-header select", HTMLSelectElement);
    type.value = "danger";
    type.dispatchEvent(new Event("change"));
    const input = control(".cm-callout-header input", HTMLInputElement);
    input.value = "Блок ] \\";
    input.dispatchEvent(new Event("input"));
    expect(text()).toBe(s.replace("tip[A]", "danger[Блок \\] \\\\]"));
    expect(first().label).toBe(input.value);
    input.value = "";
    input.dispatchEvent(new Event("input"));
    expect(text()).toBe(s.replace("tip[A]", "danger"));
  });
  it("wraps a selection with one undoable edit", () => {
    setup("Before\n\nBody\n\nAfter");
    view.dispatch({ selection: { anchor: 8, head: 12 } });
    expect(insertCallout(view, "warning")).toBe(true);
    expect(first().name).toBe("warning");
    expect(
      view.state.sliceDoc(
        view.state.selection.main.from,
        view.state.selection.main.to,
      ),
    ).toBe("Body");
    undo(view);
    expect(text()).toBe("Before\n\nBody\n\nAfter");
    redo(view);
    expect(first().name).toBe("warning");
  });
  it("inserts after the current block and selects the editable placeholder", () => {
    setup(":::note\nA\n:::");
    view.dispatch({ selection: { anchor: 8 } });
    expect(insertCallout(view, "tip")).toBe(true);
    expect(text()).toBe(":::note\nA\n:::\n\n:::tip\nText\n:::");
    view.dispatch(view.state.replaceSelection("New"));
    expect(text()).toContain(":::tip\nNew\n:::");
  });
  it("preserves literal examples and incomplete input", () => {
    const s = "~~~md\n:::tip\nBody\n:::\n~~~\n\n:::warning\nunfinished";
    setup(s);
    expect(view.dom.querySelector(".cm-callout-header")).toBeNull();
    view.dispatch({ selection: { anchor: 9 } });
    expect(insertCallout(view, "info")).toBe(false);
    expect(text()).toBe(s);
  });
  it("keeps local Markdown editable when a marker is temporarily invalid", () => {
    const s = ":::note\n**Body**\n:::\n\n:::info\nOther\n:::";
    setup(s);
    blockAction(view, first(), "source");
    expect(view.contentDOM.textContent).toContain("**Body**");
    expect(view.dom.querySelectorAll(".cm-callout-header")).toHaveLength(1);
    view.dispatch({ changes: { from: 3, to: 7, insert: "ti" } });
    expect(sourceRange(view.state)?.to).toBe(s.indexOf("\n\n") - 2);
    view.dispatch({ changes: { from: 5, insert: "p" } });
    control(".cm-md-code-done", HTMLButtonElement).click();
    expect(sourceRange(view.state)).toBeNull();
    expect(text()).toBe(s.replace("note", "tip"));
    expect(view.dom.querySelectorAll(".cm-callout-header")).toHaveLength(2);
  });
  it("duplicates, unwraps and deletes whole blocks without touching neighbors", () => {
    const s = ":::note[Title]\n**Body**\n:::";
    setup(s + "\n\nAfter");
    blockAction(view, first(), "duplicate");
    expect(text()).toBe(s + "\n\n" + s + "\n\nAfter");
    undo(view);
    blockAction(view, first(), "unwrap");
    expect(text()).toBe("**Body**\n\nAfter");
    undo(view);
    blockAction(view, first(), "delete");
    expect(text()).toBe("\nAfter");
    undo(view);
    expect(text()).toBe(s + "\n\nAfter");
  });
  it("handles nesting, local headings and mode switches without mutation", () => {
    const s = "::::accordion[FAQ]\n:::tip\n## Local\n:::\n::::\n\n## Global";
    setup(s);
    expect(view.dom.querySelectorAll(".cm-callout-header")).toHaveLength(1);
    expect(extractHeadingsFromMarkdown(s).map((h) => h.title)).toEqual([
      "Global",
    ]);
    view.dispatch({ effects: mode.reconfigure([]) });
    expect(view.contentDOM.textContent).toContain(":::tip");
    view.dispatch({ effects: mode.reconfigure(visual()) });
    expect(text()).toBe(s);
    expect(view.dom.querySelectorAll(".cm-callout-header")).toHaveLength(1);
  });
});
