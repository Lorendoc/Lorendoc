import { describe, expect, it } from "vitest";
import {
  compileMarkdown,
  type CompilationContext,
} from "../../src/service/markdown/index.js";

const context: CompilationContext = {
  projectSlug: "test",
  pageId: "intro",
  fileName: "intro.md",
  pages: [{ id: "main", file: "main.md" }],
  resolvePageUrl: ({ pageId, query, fragment }) =>
    "/projects/test/pages/" +
    pageId +
    (query ? "?" + query : "") +
    (fragment ? "#" + fragment : ""),
  resolveAssetUrl: (file) => "/assets/" + file,
};
describe("accordions", () => {
  it("renders independent native controls with escaped labels and authored initial state", async () => {
    const doc = await compileMarkdown(
      ":::accordion[<b>First</b>]\n**Body**\n:::\n\n:::accordion[Second]{open}\nText\n:::",
    );
    expect(doc.html).toContain(
      '<details class="ld-accordion"><summary>&#x3C;b>First&#x3C;/b></summary>',
    );
    expect(doc.html).toContain(
      '<details class="ld-accordion" open><summary>Second</summary>',
    );
    expect(doc.html).toContain("<strong>Body</strong>");
    expect(doc.headings).toEqual([]);
    expect(doc.plainText).toBe("<b>First</b>\nBody\n\nSecond\nText");
  });
  it("keeps local anchors, nested callouts and assets in the shared pipeline", async () => {
    const doc = await compileMarkdown(
      "::::accordion[Details]\n## Local {#here}\n\n:::tip\n![Image](../assets/images/a.png)\n:::\n::::\n\n# Global",
      { context },
    );
    expect(doc.headings.map((h) => h.id)).toEqual(["global"]);
    expect(doc.html).toContain('<h2 id="here">Local</h2>');
    expect(doc.html).toContain("ld-callout-tip");
    expect(doc.html).toContain('src="/assets/a.png"');
    expect(doc.assets[0]?.resolved).toBe(true);
  });
});
describe("cards", () => {
  it("routes the title and body links separately and keeps plain text readable", async () => {
    const doc = await compileMarkdown(
      ':::card[Main]{href="./main.md?lang=en#setup" icon="book"}\nRead [more](https://example.org/pages/external).\n:::',
      { context },
    );
    expect(doc.html).toContain(
      'href="/projects/test/pages/main?lang=en#setup" data-page-id="main">Main</a>',
    );
    expect(doc.html).toContain(
      '<a href="https://example.org/pages/external">more</a>',
    );
    expect(doc.html).toContain("ld-icon-book");
    expect(doc.links.map((l) => l.kind)).toEqual(["internal", "external"]);
    expect(doc.plainText).toBe("Main\nRead more.");
    expect(doc.diagnostics).toEqual([]);
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,test",
    "../../outside.md",
    "//example.org",
    "./missing.md",
  ])("omits unavailable destination %s", async (href) => {
    const doc = await compileMarkdown(
      ':::card[<img>]{href="' +
        href +
        '" icon="unknown" style="bad"}\nBody\n:::',
      { context },
    );
    expect(doc.html).not.toMatch(/<a |<img|ld-icon-|style=|unknown/u);
    expect(doc.html).toContain("&#x3C;img>");
    expect(doc.diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining([
        "INVALID_ATTRIBUTE",
        "UNKNOWN_CARD_ICON",
        href === "./missing.md" ? "BROKEN_INTERNAL_LINK" : "UNSAFE_URL",
      ]),
    );
  });
  it.each([1, 2, 3, 4, 0, 5])(
    "renders a bounded grid for columns=%i",
    async (columns) => {
      const doc = await compileMarkdown(
        "::::cards{columns=" +
          String(columns) +
          '}\n:::card[A]{icon="rocket"}\nFirst\n:::\n:::card[B]{icon="code"}\nSecond\n:::\n::::',
      );
      expect(doc.html).toContain(
        "ld-cards-" + String(columns >= 1 && columns <= 4 ? columns : 2),
      );
      expect(doc.html.match(/class="ld-card"/gu)).toHaveLength(2);
      expect(doc.plainText).toBe("A\nFirst\nB\nSecond");
      expect(doc.diagnostics).toHaveLength(
        columns >= 1 && columns <= 4 ? 0 : 1,
      );
    },
  );
  it("retains invalid groups as readable content", async () => {
    const doc = await compileMarkdown(":::cards\nFree text\n:::");
    expect(doc.html).toContain("Free text");
    expect(doc.html).not.toContain("ld-cards");
    expect(doc.diagnostics[0]?.code).toBe("INVALID_CHILDREN");
  });
});
