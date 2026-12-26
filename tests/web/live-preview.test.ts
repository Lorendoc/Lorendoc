/** @vitest-environment happy-dom */

import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { afterEach, describe, expect, it } from "vitest";
import { requestCodeSourceEffect } from "../../src/web/editor/livePreview/codeBlockSource.ts";

import {
  detectActiveFormats,
  wrapSelection,
} from "../../src/web/editor/commands/format.ts";
import {
  requestTableSourceEffect,
  serializeTable,
  tableSourceField,
  tryParseTable,
} from "../../src/web/editor/livePreview/tables.ts";
import {
  buildDecorations,
  createLivePreview,
} from "../../src/web/editor/livePreview/decorations.ts";

function createVisualView(doc: string, anchor = 0): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: EditorSelection.cursor(anchor),
      extensions: [
        markdown(),
        ...createLivePreview({ resolveImageSrc: (src) => src }),
      ],
    }),
  });
}

function visibleLineText(view: EditorView, lineNumber: number): string {
  const line = view.state.doc.line(lineNumber);
  return view.state.sliceDoc(line.from, line.to);
}

function widgetName(value: {
  spec: { widget?: { constructor: { name: string } } };
}): string | null {
  const widget = value.spec.widget;
  return widget === undefined ? null : widget.constructor.name;
}

describe("format commands", () => {
  it("wraps the current selection without rewriting the whole document", () => {
    const doc = "Install using Docker.";
    const start = doc.indexOf("Docker");
    const state = EditorState.create({
      doc,
      selection: { anchor: start, head: start + "Docker".length },
    });
    const parent = document.createElement("div");
    document.body.append(parent);
    const view = new EditorView({ state, parent });
    wrapSelection(view, "**");
    expect(view.state.doc.toString()).toBe("Install using **Docker**.");
    view.destroy();
    parent.remove();
  });

  it("detects heading and list markers on the current line", () => {
    const state = EditorState.create({
      doc: "## Title\n\n- [x] Done\n",
      selection: { anchor: 3 },
      extensions: [markdown()],
    });
    expect(detectActiveFormats(state).heading).toBe(2);

    const taskState = EditorState.create({
      doc: "## Title\n\n- [x] Done\n",
      selection: { anchor: 14 },
      extensions: [markdown()],
    });
    expect(detectActiveFormats(taskState).taskList).toBe(true);
  });
});

describe("table helpers", () => {
  it("parses and serializes a GFM table range", () => {
    const source = [
      "| Variable | Default |",
      "| --- | --- |",
      "| PORT | 8080 |",
      "| LOG_LEVEL | info |",
    ].join("\n");
    const state = EditorState.create({ doc: source });
    const parsed = tryParseTable(state.doc, 1);
    expect(parsed).not.toBeNull();
    expect(parsed?.header).toEqual(["Variable", "Default"]);
    expect(parsed?.rows).toEqual([
      ["PORT", "8080"],
      ["LOG_LEVEL", "info"],
    ]);
    if (parsed === null) {
      return;
    }
    expect(serializeTable(parsed)).toContain("| PORT | 8080 |");
  });
});

describe("stable WYSIWYG decorations", () => {
  const views: EditorView[] = [];

  afterEach(() => {
    for (const view of views.splice(0)) {
      view.destroy();
      view.dom.parentElement?.remove();
    }
  });

  it("keeps heading markers concealed while the caret is on the heading", () => {
    const view = createVisualView("# Title\n\nHello **world**\n", 2);
    views.push(view);

    const before = buildDecorations(view.state, {
      resolveImageSrc: (src) => src,
    });
    let headerHidden = false;
    before.between(0, 7, (from, to, value) => {
      if (widgetName(value) === null && to > from && from === 0 && to >= 2) {
        headerHidden = true;
      }
    });
    expect(headerHidden).toBe(true);

    view.dispatch({
      selection: EditorSelection.cursor(0),
    });
    const after = buildDecorations(view.state, {
      resolveImageSrc: (src) => src,
    });
    let stillHidden = false;
    after.between(0, 7, (from, to, value) => {
      if (widgetName(value) === null && from === 0 && to >= 2) {
        stillHidden = true;
      }
    });
    expect(stillHidden).toBe(true);
    expect(visibleLineText(view, 1)).toBe("# Title");
  });

  it("builds the same marker conceal ranges regardless of selection", () => {
    const view = createVisualView("# Title\n\nParagraph\n", 8);
    views.push(view);
    const options = { resolveImageSrc: (src: string) => src };
    const collectHidden = (state: EditorState) => {
      const ranges: Array<[number, number]> = [];
      buildDecorations(state, options).between(
        0,
        state.doc.length,
        (from, to, value) => {
          if (widgetName(value) === null && to > from) {
            ranges.push([from, to]);
          }
        },
      );
      return ranges
        .map(([from, to]) => `${String(from)}:${String(to)}`)
        .join(",");
    };
    const withCaretInParagraph = collectHidden(view.state);
    view.dispatch({ selection: EditorSelection.cursor(0) });
    const withCaretOnHeading = collectHidden(view.state);
    expect(withCaretOnHeading).toBe(withCaretInParagraph);
    expect(withCaretOnHeading.length).toBeGreaterThan(0);
  });

  it("keeps a table widget even when the caret is inside the table range", () => {
    const source = [
      "Intro",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "Outro",
    ].join("\n");
    const view = createVisualView(source, source.indexOf("| 1"));
    views.push(view);

    const deco = buildDecorations(view.state, {
      resolveImageSrc: (src) => src,
    });
    let hasTableWidget = false;
    deco.between(0, view.state.doc.length, (_from, _to, value) => {
      if (widgetName(value) === "TableWidget") {
        hasTableWidget = true;
      }
    });
    expect(hasTableWidget).toBe(true);
    expect(view.state.field(tableSourceField)).toBeNull();
  });

  it("shows raw table markdown only after an explicit Edit Markdown effect", () => {
    const source = ["| A | B |", "| --- | --- |", "| 1 | 2 |"].join("\n");
    const view = createVisualView(source, 0);
    views.push(view);

    view.dispatch({
      effects: requestTableSourceEffect.of(0),
    });
    expect(view.state.field(tableSourceField)).toBe(0);

    const deco = buildDecorations(view.state, {
      resolveImageSrc: (src) => src,
    });
    let hasTableWidget = false;
    let hasDoneButton = false;
    deco.between(0, view.state.doc.length, (_from, _to, value) => {
      const name = widgetName(value);
      if (name === "TableWidget") {
        hasTableWidget = true;
      }
      if (name === "DoneEditingTableWidget") {
        hasDoneButton = true;
      }
    });
    expect(hasTableWidget).toBe(false);
    expect(hasDoneButton).toBe(true);
    for (const insert of ["x", "y"]) {
      view.dispatch({ changes: { from: 2, insert } });
      expect(view.dom.querySelector(".cm-md-table-done")).not.toBeNull();
    }
    view.dispatch({ effects: requestTableSourceEffect.of(null) });
    expect(view.dom.querySelector("th")?.textContent).toBe("yxA");
  });

  it("keeps literal Markdown in fences and leaves the body selectable", () => {
    const body = [
      "# example",
      "%% title",
      "| A | B |",
      "| --- | --- |",
      "- item",
    ];
    const view = createVisualView(["```md", ...body, "```"].join("\n"));
    views.push(view);
    expect(view.dom.querySelector(".cm-md-code-chrome")?.parentElement).toBe(
      view.contentDOM,
    );
    expect(
      view.dom.querySelector(".cm-md-table-wrap, .cm-md-h1, .cm-md-bullet"),
    ).toBeNull();
    expect(
      Array.from(
        view.dom.querySelectorAll(".cm-md-code-body"),
        (el) => el.textContent,
      ),
    ).toEqual(body);
    view.dispatch({ effects: requestCodeSourceEffect.of(0) });
    for (const insert of ["x", "y"]) {
      view.dispatch({ changes: { from: 6, insert } });
      expect(view.dom.querySelector(".cm-md-code-done")).not.toBeNull();
      expect(view.dom.querySelector(".cm-md-code-chrome")).toBeNull();
    }
    view.dispatch({ effects: requestCodeSourceEffect.of(null) });
    expect(view.dom.querySelector(".cm-md-code-body")?.textContent).toBe(
      "yx# example",
    );
  });

  it("does not turn a mismatched separator into a table", () => {
    const doc = EditorState.create({ doc: "| A | B |\n| --- |" }).doc;
    expect(tryParseTable(doc, 1)).toBeNull();
  });

  it("preserves br tags in the document buffer under visual decorations", () => {
    const view = createVisualView(
      "# Title\n\nFirst line<br>Second line\n\n**bold**\n",
    );
    views.push(view);
    expect(view.state.doc.toString()).toContain("<br>");
    expect(view.state.doc.toString()).toContain("**bold**");
  });
});
