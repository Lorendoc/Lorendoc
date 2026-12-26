import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  parseExtensions,
  registry,
  type Range,
} from "../../src/shared/markdown/extensions/index.js";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

function block(source: string) {
  const { tree, diagnostics } = parseExtensions(source);
  expect(diagnostics).toEqual([]);
  const n = tree.children[0];
  if (n?.type !== "extension") throw Error("Expected a container");
  return n;
}
describe("shared Markdown syntax", () => {
  it("parses every example in the Extended Markdown guide", () => {
    const spec = readFileSync("EXTENDED_MARKDOWN.md", "utf8");
    const examples = unified()
      .use(remarkParse)
      .parse(spec)
      .children.filter((n) => n.type === "code" && n.lang === "markdown");
    expect(examples.length).toBeGreaterThanOrEqual(8);
    for (const n of examples)
      if (n.type === "code")
        expect(parseExtensions(n.value).diagnostics).toEqual([]);
  });
  it("preserves multiline inline code containing a closer", () => {
    const s = ":::note\nExample `a\n:::\nb`\n:::";
    expect(block(s).children).toMatchObject([
      {
        type: "paragraph",
        children: [
          { type: "text" },
          { type: "inlineCode", value: "a\n:::\nb" },
        ],
      },
    ]);
  });
  it("recovers mixed group content without orphaned panels", () => {
    const r = parseExtensions("::::tabs\nExtra\n\n:::tab[A]\nBody\n:::\n::::");
    expect(r.diagnostics.map((d) => d.code)).toEqual(["INVALID_CHILDREN"]);
    expect(r.tree.children.every((n) => n.type === "paragraph")).toBe(true);
    expect(r.tree.children).toHaveLength(6);
  });
  it.each(["note", "info", "tip", "warning", "danger"])(
    "parses %s with Markdown children",
    (name) => {
      const n = block(":::" + name + "\n**Bold**\n\n- [x] ok\n:::");
      expect(n.name).toBe(name);
      expect(n.children.map((c) => c.type)).toEqual(["paragraph", "list"]);
    },
  );
  it("tracks UTF-16 offsets across CRLF, escaped labels and attributes", () => {
    const s = ":::accordion[🦊 Привет\\] \\\\]{open}\r\n## Body\r\n:::  ";
    const n = block(s);
    const slice = ({ from, to }: Range) => s.slice(from, to);
    expect(n.label).toBe("🦊 Привет] \\");
    expect(n.labelRange && slice(n.labelRange)).toBe("🦊 Привет\\] \\\\");
    expect(slice(n.opening)).toBe(s.split("\r")[0]);
    expect(slice(n.body)).toBe("## Body\r\n");
    expect(slice(n.closing)).toBe(":::  ");
    expect(n.attributes.map(slice)).toEqual(["open"]);
    expect(n.children[0]?.position?.start.offset).toBe(s.indexOf("##"));
  });
  it("pairs siblings and validates card settings", () => {
    const n = block(
      '::::cards{columns=3}\n:::card[A]{href="./a.md" icon="book"}\nBody\n:::\n:::card[B]\n:::\n::::',
    );
    expect(n.settings).toEqual({ columns: 3 });
    expect(n.children).toMatchObject([
      { name: "card", settings: { href: "./a.md", icon: "book" } },
      { name: "card", label: "B" },
    ]);
    expect(registry.cards.defaults.columns).toBe(2);
  });
  it("retains the first valid setting and reports each discarded token", () => {
    const { tree, diagnostics } = parseExtensions(
      "::::cards{columns=5 columns=3 columns=1 foo constructor}\n:::card[A]\n:::\n::::",
    );
    expect(tree.children[0]).toMatchObject({ settings: { columns: 3 } });
    expect(diagnostics.map((d) => d.code)).toEqual(
      Array(4).fill("INVALID_ATTRIBUTE"),
    );
    expect(diagnostics[0]).toMatchObject({ line: 1, column: 11 });
  });
  it("keeps fences opaque and supports adjacent nested tab blocks", () => {
    const n = block(
      "::::tabs\n:::tab[A]\n~~~js\n:::\n~~~\n:::\n:::tab[B]\nB\n:::\n::::",
    );
    expect(n.children).toMatchObject([
      { label: "A", children: [{ type: "code", value: ":::" }] },
      { label: "B" },
    ]);
  });
  it("respects quote and list boundaries", () => {
    const r = parseExtensions(
      "> :::note\n> text\n> :::\n\n- :::tip\n  text\n  :::",
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.tree.children).toMatchObject([
      { children: [{ name: "note" }] },
      { children: [{ children: [{ name: "tip" }] }] },
    ]);
  });
  it.each([
    ":::unknown",
    ":::tab[X]",
    ":::card",
    ":::note[unfinished",
    ":::tabs",
    ":::cards",
    ":::code-tabs",
    ":::accordion[ ]",
  ])("recovers %s", (opener) => {
    const { tree, diagnostics } = parseExtensions(opener + "\n:::\n# End");
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(tree.children.map((c) => c.type)).toEqual([
      "paragraph",
      "paragraph",
      "heading",
    ]);
  });
  it("does not capture the rest of the page on an incorrect closer", () => {
    const r = parseExtensions(":::note\ntext\n::::\n# End\n\n:::tip\nok\n:::");
    expect(r.tree.children.at(-2)?.type).toBe("heading");
    expect(r.tree.children.at(-1)).toMatchObject({ name: "tip" });
    expect(r.diagnostics.map((d) => d.code)).toContain("UNCLOSED_CONTAINER");
  });
  it("rejects nested groups even inside accordions", () => {
    const r = parseExtensions(
      "::::::tabs\n:::::tab[A]\n::::accordion[B]\n:::code-tabs\n~~~js\nx\n~~~\n:::\n::::\n:::::\n::::::",
    );
    expect(r.diagnostics[0]?.code).toBe("INVALID_NESTING");
  });
  it("enforces eight levels and strictly shorter runs", () => {
    function nested(depth: number) {
      const runs = Array.from({ length: depth }, (_, i) =>
        ":".repeat(depth + 2 - i),
      );
      return [...runs.map((r) => r + "accordion[X]"), ...runs.reverse()].join(
        "\n",
      );
    }
    expect(parseExtensions(nested(8)).diagnostics).toEqual([]);
    expect(parseExtensions(nested(9)).diagnostics[0]?.code).toBe(
      "INVALID_NESTING",
    );
    expect(
      parseExtensions(":::accordion[A]\n:::note\n:::\n:::").diagnostics[0]
        ?.code,
    ).toBe("INVALID_NESTING");
  });
  it("keeps CommonMark and GFM unchanged outside extensions", () => {
    const s =
      ":word[x]\n\n::leaf\n\n\\:::note\n\n`:::note`\n\n    :::note\n\n---\n\n# Title {#id}\n\n|a|\n|-|\n|b|\n\n~~~md\n:::tip\n:::\n~~~";
    const r = parseExtensions(s);
    expect(r.tree).toEqual(unified().use(remarkParse).use(remarkGfm).parse(s));
    expect(r.diagnostics).toEqual([]);
  });
});
describe("fence metadata", () => {
  it("tracks ranges, flags, escaped strings and source line ranges", () => {
    const s =
      '```ts title="a\\"b" start=10 wrap highlight="1,2-3,4,3-1"\r\na\r\nb\r\nc\r\n```';
    const r = parseExtensions(s);
    const f = r.fences[0];
    expect(f).toMatchObject({
      title: 'a"b',
      start: 10,
      lineNumbers: true,
      wrap: true,
      highlights: [
        { first: 1, last: 1 },
        { first: 2, last: 3 },
      ],
    });
    expect(s.slice(f?.body.from, f?.body.to)).toBe("a\r\nb\r\nc\r\n");
    expect(r.diagnostics.map((d) => d.code)).toEqual([
      "INVALID_HIGHLIGHT",
      "INVALID_HIGHLIGHT",
    ]);
  });
  it("supports captions and literal mermaid in code tabs", () => {
    const s =
      ':::code-tabs\n%% title\nExample\n\n~~~mermaid tab="A"\nA-->B\n~~~\n\n%% description\nText\n%% /description\n:::';
    expect(block(s).name).toBe("code-tabs");
    expect(parseExtensions(s).fences[0]?.tab).toBe("A");
  });
  it("ignores ordinary info and reports tab outside code tabs", () => {
    expect(
      parseExtensions("~~~js arbitrary info\nwrap\n~~~").diagnostics,
    ).toEqual([]);
    expect(parseExtensions('~~~js tab="A"\n~~~').diagnostics[0]?.code).toBe(
      "INVALID_ATTRIBUTE",
    );
  });
});
