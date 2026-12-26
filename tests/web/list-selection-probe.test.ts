/** @vitest-environment happy-dom */

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { afterEach, describe, expect, it } from "vitest";

import {
  trimListMarkersFromRange,
  wrapSelection,
} from "../../src/web/editor/commands/format.ts";
import {
  buildDecorations,
  createLivePreview,
} from "../../src/web/editor/livePreview/decorations.ts";

function createVisualView(doc: string): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        markdown(),
        ...createLivePreview({ resolveImageSrc: (src) => src }),
      ],
    }),
  });
}

describe("list marker decoration ranges", () => {
  const views: EditorView[] = [];

  afterEach(() => {
    for (const view of views.splice(0)) {
      view.destroy();
      view.dom.parentElement?.remove();
    }
  });

  it("reports replace ranges for bullet and ordered markers including trailing space", () => {
    const doc = "- first\n- second\n\n1. one\n2. two\n";
    const state = EditorState.create({ doc, extensions: [markdown()] });
    const ranges: Array<{ from: number; to: number; name: string | null }> = [];
    buildDecorations(state, { resolveImageSrc: (s) => s }).between(
      0,
      doc.length,
      (from, to, value) => {
        const spec = value.spec as { widget?: object; class?: string };
        const w = spec.widget;
        const name = w ? w.constructor.name : spec.class || "hide";
        ranges.push({
          from,
          to,
          name: typeof name === "string" ? name : String(name),
        });
      },
    );
    expect(ranges).toEqual([
      { from: 0, to: 2, name: "BulletWidget" },
      { from: 8, to: 10, name: "BulletWidget" },
      { from: 18, to: 21, name: "OrderedMarkerWidget" },
      { from: 25, to: 28, name: "OrderedMarkerWidget" },
    ]);
  });

  it("trims list markers before wrapping inline marks", () => {
    const doc = "- hello world\n";
    const state = EditorState.create({ doc });
    expect(trimListMarkersFromRange(state.doc, 0, 13)).toEqual({
      from: 2,
      to: 13,
    });
  });

  it("wrapSelection leaves list markers outside bold marks", () => {
    const view = createVisualView("- hello world\n");
    views.push(view);
    view.dispatch({
      selection: { anchor: 0, head: 13 },
    });
    wrapSelection(view, "**");
    expect(view.state.doc.toString()).toBe("- **hello world**\n");
  });

  it("renders bullet widgets for list markers", () => {
    const view = createVisualView("- alpha\n\n- beta\n");
    views.push(view);
    view.requestMeasure();
    const bullets = view.dom.querySelectorAll(".cm-md-bullet");
    expect(bullets.length).toBeGreaterThanOrEqual(2);
  });
});
