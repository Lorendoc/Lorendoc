import { describe, expect, it } from "vitest";
import { compileMarkdown } from "../../src/service/markdown/index.js";
import { enhanceViewerHtml } from "../../src/service/viewer/enhance.js";

describe("semantic fence metadata", () => {
  it.each([true, false])(
    "preserves code and line offsets with Shiki %s",
    async (highlighting) => {
      const source =
        '~~~ts title="greeting.ts" start=10 highlight="1,3-4" wrap\nconst x = 1;\n\nx;\nx;\n~~~';
      const doc = await compileMarkdown(source, { highlighting });
      expect(doc.diagnostics).toEqual([]);
      expect(doc.html).toContain('<p class="ld-code-title">greeting.ts</p>');
      expect(doc.html).toContain("ld-code-wrap");
      expect(doc.html).not.toContain('class="line" class=');
      expect(doc.html.match(/data-line="\d+"/gu)).toEqual(
        [10, 11, 12, 13].map((n) => 'data-line="' + String(n) + '"'),
      );
      expect(
        [...doc.html.matchAll(/ld-code-highlight" data-line="(\d+)"/gu)].map(
          (m) => m[1],
        ),
      ).toEqual(["10", "12", "13"]);
      expect(doc.plainText).toBe("greeting.ts\n\nconst x = 1;\n\nx;\nx;");
      expect(doc.headings).toEqual([]);
      const viewer = enhanceViewerHtml(doc.html);
      const code = /<code[^>]*>([\s\S]*?)<\/code>/u.exec(viewer)?.[1];
      expect(code?.replace(/<[^>]+>/gu, "")).toBe("const x = 1;\n\nx;\nx;");
      expect(viewer).toContain('class="code-copy"');
    },
  );
  it.each(["\n", "\n\n"])(
    "prefers rich Phase 06 captions with separator %j",
    async (gap) => {
      const source =
        "%% title" +
        gap +
        'Initialize **client**\n\n~~~rust title="shadow" lineNumbers\nlet x = 1;\n~~~\n\n%% description' +
        gap +
        "See [docs](https://example.org)." +
        gap +
        "%% /description";
      const result = await compileMarkdown(source, { highlighting: false });
      expect(result.html.match(/ld-code-title/gu)).toHaveLength(1);
      expect(result.html).toContain("Initialize <strong>client</strong>");
      expect(result.html).toContain('class="ld-code-desc">See <a');
      expect(result.html).not.toMatch(/shadow|%%/u);
      expect(result.diagnostics).toMatchObject([
        { code: "DUPLICATE_CODE_TITLE" },
      ]);
      expect(result.links).toHaveLength(1);
    },
  );
  it("keeps attributes inert and ignores invalid lines and start", async () => {
    const result = await compileMarkdown(
      '~~~unknown title="<script>alert(1)</script>" start=0 highlight="1,2-999999999,0,foo" onclick="bad"\nx\n~~~',
    );
    expect(result.html).not.toMatch(/<script|onclick|data-line=/u);
    expect(result.html).toContain("ld-code-highlight");
    expect(
      result.diagnostics.filter((d) => d.code === "INVALID_HIGHLIGHT"),
    ).toHaveLength(3);
    expect(result.diagnostics.map((d) => d.code)).toContain(
      "UNKNOWN_CODE_LANGUAGE",
    );
  });
  it("matches by position across nested containers and indented code", async () => {
    const result = await compileMarkdown(
      '    plain\n\n:::tip\n~~~txt title="Example" start=21\ninside\n~~~\n:::\n\n~~~txt\noutside\n~~~',
      { highlighting: false },
    );
    expect(result.html.match(/data-line=/gu)).toHaveLength(1);
    expect(result.html).toContain('data-line="21">inside');
    expect(result.html).toContain('ld-code-title">Example');
  });
});
