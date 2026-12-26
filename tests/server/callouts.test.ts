import { describe, it, expect } from "vitest";
import { compileMarkdown } from "../../src/service/markdown/index.js";

describe("Extended Markdown compiler", () => {
  it.each(["Note", "Info", "Tip", "Warning", "Danger"])(
    "renders %s with a default label",
    async (title) => {
      const kind = title.toLowerCase();
      const result = await compileMarkdown(":::" + kind + "\n**Content**\n:::");
      expect(result.html).toContain(
        'class="ld-callout ld-callout-' + kind + '" role="note"',
      );
      expect(result.html).toContain(
        'class="ld-callout-title">' + title + "</div>",
      );
      expect(result.html).toContain("<strong>Content</strong>");
      expect(result.plainText).toBe(title + "\nContent");
      expect(result.headings).toEqual([]);
      expect(result.diagnostics).toEqual([]);
    },
  );
  it("reserves top-level anchors and retains local headings, lists, tables and code", async () => {
    const doc = await compileMarkdown(
      ":::tip[Setup]\n## Install\n\n- Step\n\n| A |\n|---|\n| B |\n\n~~~js\nconst a = 1\n~~~\n:::\n\n## Install",
    );
    expect(doc.headings).toEqual([
      { id: "install", level: 2, title: "Install" },
    ]);
    expect(doc.html).toContain('id="install-1"');
    expect(doc.html).toContain("<table>");
    expect(doc.html).toContain("<li>Step</li>");
    expect(doc.html).toContain("shiki");
    expect(doc.plainText).toContain("Setup\nInstall");
  });
  it("escapes labels, ignores attributes and neutralizes unsafe body content", async () => {
    const doc = await compileMarkdown(
      ':::danger[<img src=x onerror=alert(1)>]{style="position:fixed" onclick="evil"}\n<script>alert(1)</script>\n\n[Unsafe](javascript:alert)\n:::',
    );
    expect(doc.html).not.toMatch(
      /<img|<script|position:fixed|onclick=|href="javascript:/u,
    );
    expect(doc.html).toContain("&#x3C;img");
    expect(doc.diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining([
        "INVALID_ATTRIBUTE",
        "UNSUPPORTED_HTML",
        "UNSAFE_URL",
      ]),
    );
  });
  it("keeps literal examples, invalid markers and future containers readable", async () => {
    const doc = await compileMarkdown(
      "~~~md\n:::note\n:::\n~~~\n\n:::future\n~~~js\nx\n~~~\n:::\n\n:::note\nUnclosed\n\n# End",
      { highlighting: false },
    );
    expect(doc.html).not.toContain("ld-callout");
    expect(doc.html).toContain(":::future");
    expect(doc.html).toContain(":::note\n:::");
    expect(doc.headings[0]?.title).toBe("End");
    expect(doc.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "UNCLOSED_CONTAINER",
        line: 12,
        column: 1,
      }),
    );
  });
  it("processes caption markers inside the callout only", async () => {
    const doc = await compileMarkdown(
      ":::info\n%% title\n\nDemo\n\n~~~ts\nconst x = 1\n~~~\n:::\n\nOutside",
      { highlighting: false },
    );
    expect(doc.html).toContain('<p class="ld-code-title">Demo</p>');
    expect(doc.html).toContain("<p>Outside</p>");
  });
});
