import { expect, it } from "vitest";
import {
  compileMarkdown,
  MAX_MARKDOWN_BYTES,
} from "../../src/service/markdown/index.js";

it("compiles 256 callouts at the UTF-8 limit and rejects an extra byte", async () => {
  const block = ":::note[Résumé]\n" + "x".repeat(4000) + "\n:::\n\n";
  const body = block.repeat(256);
  const source =
    body + "z".repeat(MAX_MARKDOWN_BYTES - Buffer.byteLength(body));
  const result = await compileMarkdown(source);
  expect(result.diagnostics).toEqual([]);
  expect(result.html.match(/ld-callout-body/gu)).toHaveLength(256);
  expect(result.plainText.endsWith("z")).toBe(true);
  await expect(compileMarkdown(source + "!")).rejects.toMatchObject({
    code: "DOCUMENT_TOO_LARGE",
  });
}, 15000);

it("preserves GFM and legacy captions alongside untrusted nested content", async () => {
  const source = [
    "~~old~~",
    "",
    "%% title",
    "Legacy",
    "",
    "~~~js",
    "a()",
    "~~~",
    "",
    "::::accordion[Details]",
    ':::card[Link]{href="javascript:alert(1)" onclick="bad"}',
    "<img src=x onerror=bad>",
    "",
    "[unsafe](javascript:bad)",
    ":::",
    "::::",
    "",
    "## After",
  ].join("\n");
  const { html, diagnostics } = await compileMarkdown(source);
  expect(html).toContain("<del>old</del>");
  expect(html).toContain("Legacy");
  expect(html).toContain("ld-card-title");
  expect(html).toContain("After");
  expect(html).not.toMatch(/<img|<[^>]+(?:onerror|onclick|javascript:)/iu);
  expect(diagnostics.length).toBeGreaterThan(0);
});
