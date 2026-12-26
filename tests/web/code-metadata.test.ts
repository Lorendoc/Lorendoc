/** @vitest-environment happy-dom */
import { describe, it, expect, afterEach, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undo, redo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { createLivePreview } from "../../src/web/editor/livePreview/decorations";
import { codeBlockBodyText } from "../../src/web/editor/livePreview/codeBlockOps";
import { fenceAt } from "../../src/web/editor/visual/extensions/blocks";
import {
  settingsOf,
  updateCodeSettings,
  openCodeSettings,
} from "../../src/web/editor/visual/extensions/codeMetadata";

let view: EditorView;
function setup(doc: string) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        markdown(),
        createLivePreview({ resolveImageSrc: (src) => src }),
      ],
    }),
  });
  vi.spyOn(view, "focus").mockImplementation(() => undefined);
}
function getFence(from = 0) {
  const f = fenceAt(view.state.doc, from);
  if (!f) throw Error("Missing fence");
  return f;
}
afterEach(() => {
  view.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("visual code settings", () => {
  it("shows a title and numbers logical lines including blank ones", () => {
    setup(
      '~~~ts title="greeting.ts" lineNumbers start=10 highlight="1,3-4" wrap\nA\n\nB\nC\n~~~',
    );
    expect(view.dom.querySelector(".cm-md-fence-title")?.textContent).toBe(
      "greeting.ts",
    );
    expect(
      Array.from(view.dom.querySelectorAll(".ld-code-highlight"), (n) =>
        n.getAttribute("data-line"),
      ),
    ).toEqual(["10", "12", "13"]);
    expect(view.dom.querySelectorAll(".ld-code-wrap")).toHaveLength(4);
    expect(codeBlockBodyText(view.state.doc, 0)).toBe("A\n\nB\nC");
  });
  it("changes just the info string in one history step and preserves unknown keys and captions", () => {
    const s =
      '%% title\n**Rich**\n\n~~~~ts  title="hidden" vendor="x y" tab="A" wrap\nx\ny\n~~~~\n\n%% description\nDetails\n%% /description';
    setup(s);
    const f = getFence(s.indexOf("~~~~"));
    expect(view.dom.querySelector(".cm-md-fence-title")).toBeNull();
    expect(updateCodeSettings(view, f, settingsOf(f))).toBe(false);
    expect(
      updateCodeSettings(view, f, {
        title: 'a"b\\c',
        start: 7,
        lineNumbers: true,
        highlight: "2",
        wrap: false,
      }),
    ).toBe(true);
    const edited = view.state.doc.toString();
    expect(edited).toBe(
      s
        .replace('title="hidden"', 'title="a\\"b\\\\c"')
        .replace(" wrap", ' highlight="2" lineNumbers start=7'),
    );
    undo(view);
    expect(view.state.doc.toString()).toBe(s);
    redo(view);
    expect(view.state.doc.toString()).toBe(edited);
  });
  it("handles bare fences, nested literal delimiters and implicit numbering", () => {
    setup("````\n```\ntext\n````");
    const f = getFence();
    expect(codeBlockBodyText(view.state.doc, 0)).toBe("```\ntext");
    updateCodeSettings(view, f, {
      ...settingsOf(f),
      start: 8,
      lineNumbers: true,
    });
    expect(getFence().node.lang).toBe("plaintext");
    expect(getFence().start).toBe(8);
    const after = getFence();
    updateCodeSettings(view, after, {
      ...settingsOf(after),
      lineNumbers: false,
      start: 1,
    });
    expect(view.state.doc.toString()).toBe("````plaintext\n```\ntext\n````");
  });
  it("applies the dialog values to the current fence", () => {
    setup("~~~ts start=10\none\ntwo\n~~~");
    openCodeSettings(view, 0, false);
    const dialog = document.querySelector("dialog");
    const title = dialog?.querySelector<HTMLInputElement>(
      '[aria-label="Title"]',
    );
    const numbers = dialog?.querySelector<HTMLInputElement>(
      '[aria-label="Line numbers"]',
    );
    const form = dialog?.querySelector("form");
    if (!title || !numbers || !form) throw Error("Missing settings form");
    expect(numbers.checked).toBe(true);
    title.value = "demo.ts";
    numbers.click();
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(view.state.doc.toString()).toBe(
      '~~~ts title="demo.ts"\none\ntwo\n~~~',
    );
  });
  it("rejects out-of-range highlights without mutating the document", () => {
    const source = '~~~js title="original"\nx\n~~~';
    setup(source);
    openCodeSettings(view, 0, false);
    const input = document.querySelector<HTMLInputElement>(
      '[aria-label="Highlight lines"]',
    );
    const form = document.querySelector("dialog form");
    if (!input || !form) throw Error("Missing range input");
    input.value = "1-2";
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(input.validity.valid).toBe(false);
    expect(view.state.doc.toString()).toBe(source);
  });
});
