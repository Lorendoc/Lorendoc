import { it, expect } from "vitest";
import { compileMarkdown } from "../../src/service/markdown/index.js";
import { enhanceViewerHtml } from "../../src/service/viewer/enhance.js";

it("marks only closed Mermaid fences and keeps captions and source readable without scripts", async () => {
  const doc = await compileMarkdown(
    '~~~mermaid title="Путь"\nflowchart LR\nA-->B\n~~~\n\n:::code-tabs\n~~~mermaid\nA-->C\n~~~\n:::\n\n~~~mermaid\nA-->D',
  );
  expect(doc.html.match(/ld-mermaid/gu)).toHaveLength(1);
  expect(doc.html).toContain('class="ld-code-title">Путь');
  expect(doc.plainText).toContain("A-->B");
  expect(doc.html).not.toContain("<svg");
  expect(enhanceViewerHtml(doc.html)).toContain('data-language="mermaid"');
});
it("keeps unsafe diagram text escaped and honors Phase 06 titles", async () => {
  const doc = await compileMarkdown(
    '%% title\nLegacy\n\n~~~mermaid title="Ignored"\n<script>alert(1)</script>\n~~~',
  );
  expect(doc.html).toContain("Legacy");
  expect(doc.html).not.toMatch(/<script|Ignored/u);
  expect(doc.plainText).toContain("<script>");
});
