/** @vitest-environment happy-dom */
import { afterEach, expect, it, vi } from "vitest";
import {
  checkDiagram,
  cleanSvg,
  diagramLimits,
  renderDiagram,
  setDiagramBundle,
} from "../../src/web/content/extensions/mermaid";
import { initializeDiagrams } from "../../src/web/content/extensions/diagrams";
import * as renderer from "../../src/web/content/extensions/mermaid";
import { EditorView } from "@codemirror/view";
import { history, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { createLivePreview } from "../../src/web/editor/livePreview/decorations";
import { insertDiagram } from "../../src/web/editor/visual/extensions/containerHeader";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
it.each([
  "%%{init: {}}%%",
  "---\nconfig: {}\n---",
  "A[<b>X</b>]",
  "click A callback",
  "A@{img: 'plot.png'}",
  "linkStyle 0 color:red",
  "A[https://example.com]",
  "A[URL(x)]",
])("blocks unsafe input %s", (data) => {
  expect(() => {
    checkDiagram("flowchart LR\n" + data);
  }).toThrow(/disabled/u);
});
it.each([
  "X".repeat(513),
  "\n".repeat(200),
  "A-->B\n".repeat(101),
  "A ".repeat(200).concat("\n").repeat(7),
  ("Ж".repeat(500) + "\n").repeat(17),
])("bounds diagram complexity %#", (data) => {
  expect(() => {
    checkDiagram(data);
  }).toThrow(/limit/u);
});
it("accepts local arrows and rejects unsafe SVG output", () => {
  checkDiagram("flowchart LR\nA[Документ] --> B[Страница]");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>';
  for (const body of [
    '<path onclick="bad()"/>',
    "<script/>",
    "<foreignObject/>",
    "<image/>",
    "<a/>",
    "<style>path { fill:url(https://example.com); }</style>",
    "x".repeat(diagramLimits.svgLength),
  ])
    expect(() => cleanSvg(svg.replace("</svg>", body + "</svg>"))).toThrow(
      /Unsupported/u,
    );
});
it("expires sandboxed work, never interpolates document text and removes the iframe", async () => {
  vi.useFakeTimers();
  const append = vi
    .spyOn(document.body, "append")
    .mockImplementation(() => undefined);
  setDiagramBundle("/mermaid.min.js");
  const pending = renderDiagram(
    "flowchart LR\nA[PrivateLabel]",
    false,
    new AbortController().signal,
  );
  const frame = append.mock.calls[0]?.[0] as HTMLIFrameElement;
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame.srcdoc).not.toContain("PrivateLabel");
  expect(frame.srcdoc).toContain('securityLevel:"strict"');
  const remove = vi.spyOn(frame, "remove");
  const rejected = expect(pending).rejects.toThrow(/timed out/u);
  vi.advanceTimersByTime(diagramLimits.timeout);
  await rejected;
  expect(remove).toHaveBeenCalledOnce();
});
it("keeps the source visible when blocked and skips code tabs", async () => {
  const article = document.createElement("article");
  const block = '<pre class="ld-mermaid"><code>click X callback</code></pre>';
  article.innerHTML = block + '<div class="ld-code-tabs">' + block + "</div>";
  document.body.append(article);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
  const dispose = initializeDiagrams(article);
  await vi.waitFor(() => {
    expect(article.querySelector(".ld-diagram-warning")?.textContent).toContain(
      "disabled",
    );
  });
  expect(article.querySelectorAll(".ld-diagram")).toHaveLength(1);
  expect(article.querySelector("pre")?.hidden).toBe(false);
  dispose();
  expect(article.querySelector(".ld-diagram")).toBeNull();
});
it("defers hidden panels and discards stale work on theme changes and disposal", async () => {
  const article = document.createElement("article");
  article.className = "viewer";
  article.dataset.theme = "dark";
  article.innerHTML =
    '<details><section hidden><pre class="ld-mermaid"><code>A--&gt;B</code></pre></section></details>';
  document.body.append(article);
  const section = article.querySelector("section");
  const details = article.querySelector("details");
  if (!section || !details) throw Error("Missing panel");
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
  const render = vi.spyOn(renderer, "renderDiagram").mockImplementation(
    (_source, _dark, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          reject(Error("Stale result"));
        });
      }),
  );
  const dispose = initializeDiagrams(article);
  await Promise.resolve();
  section.hidden = false;
  document.dispatchEvent(new Event("toggle"));
  await Promise.resolve();
  expect(render).not.toHaveBeenCalled();
  details.open = true;
  details.dispatchEvent(new Event("toggle"));
  await vi.waitFor(() => {
    expect(render).toHaveBeenCalledTimes(1);
  });
  expect(render.mock.calls[0]?.[1]).toBe(true);
  article.dataset.theme = "light";
  await vi.waitFor(() => {
    expect(render).toHaveBeenCalledTimes(2);
  });
  expect(render.mock.calls[0]?.[2].aborted).toBe(true);
  expect(render.mock.calls[1]?.[1]).toBe(false);
  dispose();
  expect(render.mock.calls[1]?.[2].aborted).toBe(true);
  expect(article.querySelector(".ld-diagram-warning")).toBeNull();
});
function editor(doc: string) {
  const view = new EditorView({
    doc,
    parent: document.body,
    extensions: [
      history(),
      markdown(),
      createLivePreview({ resolveImageSrc: (s) => s }),
    ],
  });
  vi.spyOn(view, "focus").mockImplementation(() => undefined);
  return view;
}
it("edits the original diagram, restores the widget and supports undo", () => {
  const view = editor("Before");
  insertDiagram(view);
  const initial = view.state.doc.toString();
  const edit = view.dom.querySelector<HTMLButtonElement>(
    ".cm-md-code-actions .ld-diagram-toggle",
  );
  expect(edit?.textContent).toBe("Edit diagram");
  edit?.click();
  expect(view.state.doc.toString()).toBe(initial);
  const source = document.querySelector("dialog textarea");
  if (!(source instanceof HTMLTextAreaElement))
    throw Error("Missing diagram input");
  source.value = source.value.replace("Start", "New");
  expect(view.state.doc.toString()).toBe(initial);
  source.form?.dispatchEvent(new Event("submit", { cancelable: true }));
  expect(view.dom.querySelector(".cm-diagram-source")?.textContent).toContain(
    "A[New]",
  );
  expect(view.state.selection.main.head).toBe(view.state.doc.length);
  undo(view);
  expect(view.state.doc.toString()).toBe(initial);
  undo(view);
  expect(view.state.doc.toString()).toBe("Before");
  view.destroy();
});
it("keeps code tab examples and incomplete fences editable as code", () => {
  const view = editor(
    ":::code-tabs\n~~~mermaid\nA-->B\n~~~\n:::\n\n~~~mermaid\nX",
  );
  expect(view.dom.querySelector(".cm-diagram-source")).toBeNull();
  view.destroy();
});
