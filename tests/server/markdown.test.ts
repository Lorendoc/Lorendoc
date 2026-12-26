import { describe, expect, it } from "vitest";

import {
  compileMarkdown,
  DIAGNOSTIC_CODES,
  MAX_MARKDOWN_BYTES,
  MarkdownCompileError,
  type CompilationContext,
} from "../../src/service/markdown/index.js";

function context(
  overrides: Partial<CompilationContext> = {},
): CompilationContext {
  return {
    projectSlug: "spreadwing",
    pageId: "page-install",
    fileName: "installation.md",
    pages: [
      { id: "page-install", file: "installation.md" },
      { id: "page-docker", file: "docker.md" },
    ],
    resolvePageUrl: ({ pageId, query, fragment }) => {
      const path = `/projects/spreadwing/pages/${pageId}`;
      return `${path}${query.length === 0 ? "" : `?${query}`}${fragment.length === 0 ? "" : `#${fragment}`}`;
    },
    resolveAssetUrl: (fileName) =>
      fileName === "dashboard.png"
        ? `/api/v1/projects/spreadwing/assets/${fileName}/file`
        : undefined,
    ...overrides,
  };
}

describe("markdown engine", () => {
  it("compiles standard markdown and gfm", async () => {
    const result = await compileMarkdown(
      [
        "# Title",
        "",
        "Paragraph with **bold**, *italic*, ~~strike~~, and `code`.",
        "",
        "- item",
        "  - nested",
        "",
        "1. one",
        "2. two",
        "",
        "- [x] done",
        "- [ ] todo",
        "",
        "> quote",
        "",
        "| A | B |",
        "| - | - |",
        "| 1 | 2 |",
        "",
        "---",
        "",
        "Autolink https://example.com",
        "",
        "[ref]: https://example.com/ref",
        "",
        "[Reference][ref]",
        "",
        "Footnote tip.[^note]",
        "",
        "[^note]: Extra detail.",
      ].join("\n"),
    );

    expect(result.html).toContain('<h1 id="title">Title</h1>');
    expect(result.html).toContain("<strong>bold</strong>");
    expect(result.html).toContain("<em>italic</em>");
    expect(result.html).toContain("<del>strike</del>");
    expect(result.html).toContain("<table>");
    expect(result.html).toContain('type="checkbox"');
    expect(result.html).toContain("footnote");
    expect(result.plainText).toContain("Paragraph with bold");
    expect(result.plainText).not.toContain("<strong>");
  });

  it("preserves numbered heading fragments without invalid-anchor warnings", async () => {
    const source = "# Guide\r\n\r\n[Setup](#1-setup)\r\n\r\n## 1. Setup\r\n";
    const result = await compileMarkdown(source);
    expect(result.headings.map(({ id }) => id)).toEqual(["guide", "1-setup"]);
    expect(result.html).toContain('id="1-setup"');
    expect(result.html).toContain('href="#1-setup"');
    expect(result.diagnostics).toEqual([]);
  });

  it("generates deterministic heading anchors and outline", async () => {
    const source = [
      "# Installation",
      "",
      "## Configuration",
      "",
      "## Configuration",
      "",
      "## Configuration",
      "",
      "## Übersicht",
      "",
      "## System Requirements {#requirements}",
      "",
      "## Hardware and Software Requirements {#requirements}",
      "",
      "```md",
      "# Not a heading",
      "```",
      "",
      "## `code` and **bold**",
    ].join("\n");

    const first = await compileMarkdown(source);
    const second = await compileMarkdown(source);

    expect(first.headings.map((item) => item.id)).toEqual([
      "installation",
      "configuration",
      "configuration-1",
      "configuration-2",
      "übersicht",
      "requirements",
      "requirements-1",
      "code-and-bold",
    ]);
    expect(
      first.headings.find((item) => item.id === "requirements")?.title,
    ).toBe("System Requirements");
    expect(first.html).toContain('id="übersicht"');
    expect(first.html).not.toContain("{#requirements}");
    expect(first.html).not.toContain("# Not a heading</h1>");
    expect(first.headings).toEqual(second.headings);
    expect(first.html).toEqual(second.html);
    expect(
      first.diagnostics.some(
        (item) => item.code === DIAGNOSTIC_CODES.DUPLICATE_ANCHOR,
      ),
    ).toBe(true);
  });

  it("highlights supported languages and falls back safely", async () => {
    const result = await compileMarkdown(
      [
        "```typescript",
        "const value: number = 1;",
        "```",
        "",
        "```rust",
        "fn main() {}",
        "```",
        "",
        "```bash",
        "echo hi",
        "```",
        "",
        "```json",
        '{"a":1}',
        "```",
        "",
        "```unknownlang",
        "<script>alert(1)</script>",
        "```",
        "",
        "```",
        "```",
        "",
        "```plaintext",
        "plain",
        "```",
      ].join("\n"),
    );

    expect(result.html).toContain("shiki");
    expect(result.html).toContain("--shiki-light");
    expect(result.html).toContain("--shiki-dark");
    expect(result.html).toContain("language-typescript");
    expect(result.html).toContain("language-rust");
    expect(result.html).toMatch(
      /script&gt;alert\(1\)|&#x3C;script>alert\(1\)/u,
    );
    expect(
      result.diagnostics.some(
        (item) => item.code === DIAGNOSTIC_CODES.UNKNOWN_CODE_LANGUAGE,
      ),
    ).toBe(true);
  });

  it("resolves links and assets through compilation context", async () => {
    const result = await compileMarkdown(
      [
        "[Docker](docker.md?x=1#compose)",
        "",
        "[Missing](missing.md)",
        "",
        "[Here](#configuration)",
        "",
        "[Ext](https://example.com/docs)",
        "",
        "![Dash](../assets/images/dashboard.png)",
        "",
        "![Gone](../assets/images/missing.png)",
        "",
        "![Traversal](../../other/secret.png)",
      ].join("\n"),
      { context: context() },
    );

    expect(result.html).toContain(
      'href="/projects/spreadwing/pages/page-docker?x=1#compose"',
    );
    expect(result.html).toContain('data-page-id="page-docker"');
    expect(result.html).toContain('href="#configuration"');
    expect(result.html).toContain('href="https://example.com/docs"');
    expect(result.html).toContain(
      'src="/api/v1/projects/spreadwing/assets/dashboard.png/file"',
    );
    expect(result.diagnostics.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        DIAGNOSTIC_CODES.BROKEN_INTERNAL_LINK,
        DIAGNOSTIC_CODES.MISSING_ASSET,
        DIAGNOSTIC_CODES.UNSAFE_URL,
      ]),
    );
  });

  it("keeps links stable after slug and nesting changes", async () => {
    const source = "[Docker](docker.md)";
    const moved = await compileMarkdown(source, {
      context: context({
        pages: [
          { id: "page-install", file: "installation.md" },
          { id: "page-docker", file: "docker.md" },
        ],
      }),
    });
    const renamedSlugStillSameFile = await compileMarkdown(source, {
      context: context({
        pages: [
          { id: "page-install", file: "installation.md" },
          { id: "page-docker", file: "docker.md" },
        ],
      }),
    });

    expect(moved.html).toContain("/pages/page-docker");
    expect(renamedSlugStillSameFile.html).toContain("/pages/page-docker");
  });

  it("sanitizes unsafe html and urls", async () => {
    const result = await compileMarkdown(
      [
        '<script>alert("XSS")</script>',
        "",
        '<img src="x" onerror="alert(1)">',
        "",
        "[Unsafe](javascript:alert(1))",
        "",
        "[Data](data:text/html;base64,aaaa)",
        "",
        "[Encoded](java%0ascript:alert(1))",
      ].join("\n"),
      { context: context() },
    );

    expect(result.html).not.toMatch(/<script[\s>]/iu);
    expect(result.html).not.toMatch(/<img[^>]*\sonerror=/iu);
    expect(result.html).not.toContain("javascript:");
    expect(result.html).toContain('alert("XSS")');
    expect(
      result.diagnostics.some(
        (item) => item.code === DIAGNOSTIC_CODES.UNSUPPORTED_HTML,
      ),
    ).toBe(true);
    expect(
      result.diagnostics.filter(
        (item) => item.code === DIAGNOSTIC_CODES.UNSAFE_URL,
      ).length,
    ).toBeGreaterThan(0);
  });

  it("rejects oversized documents", async () => {
    const source = "a".repeat(MAX_MARKDOWN_BYTES + 1);
    await expect(compileMarkdown(source)).rejects.toBeInstanceOf(
      MarkdownCompileError,
    );
  });

  it("isolates projects through resolver callbacks", async () => {
    const result = await compileMarkdown(
      "![Dash](../assets/images/dashboard.png)",
      {
        context: context({
          projectSlug: "other",
          resolveAssetUrl: () => undefined,
        }),
      },
    );

    expect(result.html).toContain('<img src="" alt="Dash">');
    expect(result.diagnostics[0]?.code).toBe(DIAGNOSTIC_CODES.MISSING_ASSET);
  });

  it("applies Obsidian-style image size suffixes from alt text", async () => {
    const result = await compileMarkdown(
      [
        "![Wide|200](../assets/images/dashboard.png)",
        "",
        "![Box|200x100](../assets/images/dashboard.png)",
        "",
        "![Tall|0x200](../assets/images/dashboard.png)",
        "",
        "![Also tall|x150](../assets/images/dashboard.png)",
        "",
        "![Plain](../assets/images/dashboard.png)",
        "",
        "![Not a size|abc](../assets/images/dashboard.png)",
      ].join("\n"),
      { context: context() },
    );

    expect(result.html).toContain('alt="Wide"');
    expect(result.html).toContain('width="200"');
    expect(result.html).toMatch(
      /alt="Box"[^>]*width="200"[^>]*height="100"|alt="Box"[^>]*height="100"[^>]*width="200"/u,
    );
    expect(result.html).toContain('alt="Tall"');
    expect(result.html).toContain('height="200"');
    expect(result.html).not.toMatch(/alt="Tall"[^>]*width=/u);
    expect(result.html).toContain('alt="Also tall"');
    expect(result.html).toContain('height="150"');
    expect(result.html).toContain('alt="Plain"');
    expect(result.html).toContain('alt="Not a size|abc"');
  });
});
