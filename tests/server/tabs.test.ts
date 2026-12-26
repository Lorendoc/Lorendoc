import { it, expect } from "vitest";
import { compileMarkdown } from "../../src/service/markdown/index.js";

it("renders readable content panels and indexes nested content without promoting headings", async () => {
  const doc = await compileMarkdown(
    ":::::tabs\n::::tab[<One>]\n## Local\n::::\n::::tab[Two]\n:::tip\n[Link](https://example.com)\n:::\n::::\n:::::\n\n## Local",
  );
  expect(doc.html).toContain('class="ld-tab-label">&#x3C;One>');
  expect(doc.html.match(/class="ld-tab-panel"/g)).toHaveLength(2);
  expect(doc.html).not.toMatch(/hidden|:::|<button/);
  expect(doc.headings).toHaveLength(1);
  expect(doc.html).toContain('id="local"');
  expect(doc.html).toContain('href="https://example.com"');
  expect(doc.plainText).toMatch(/<One>\s+Local\s+Two\s+Tip\s+Link/);
});

it.each([true, false])(
  "groups titles, descriptions and metadata by fence, highlighting %s",
  async (highlighting) => {
    const doc = await compileMarkdown(
      ':::code-tabs\n%% title\n**Legacy**\n\n~~~js tab="First" title="ignored" lineNumbers wrap\nx\n~~~\n\n%% description\nAbout X\n%% /description\n\n~~~mermaid title="Example"\nA-->B\n~~~\n\n~~~\ny\n~~~\n:::',
      { highlighting },
    );
    const panels = doc.html.split('<div class="ld-tab-panel">');
    expect(panels).toHaveLength(4);
    expect(panels[1]).toMatch(/First.*Legacy.*ld-code-wrap.*About X/s);
    expect(panels[2]).toMatch(/ld-tab-label">mermaid.*Example.*<pre/s);
    expect(panels[3]).toContain("Code 3");
    expect(doc.plainText).toBe(
      "First\nLegacy\nx\nAbout X\nmermaid\nExample\nA-->B\nCode 3\ny",
    );
    expect(doc.html).not.toContain("ignored");
  },
);

it("leaves invalid groups readable", async () => {
  const doc = await compileMarkdown(":::code-tabs\nNot a fence\n:::");
  expect(doc.html).toContain(":::code-tabs");
  expect(doc.html).not.toContain("ld-tabs");
});
