/** @vitest-environment happy-dom */

import { Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import {
  DESCRIPTION_CLOSE,
  DESCRIPTION_OPEN,
  hasDescription,
  hasTitle,
  resolveCodeCaptionRegion,
  TITLE_MARKER,
} from "../../src/web/editor/livePreview/codeBlockOps.ts";
import {
  applyCodeCaptions,
  textParagraph,
} from "../../src/service/markdown/codeCaptions.ts";
import type { Root as MdastRoot } from "mdast";

describe("codeBlockOps regions", () => {
  it("resolves fence-only blocks without captions", () => {
    const doc = Text.of(["```js", "console.log(1)", "```"]);
    const region = resolveCodeCaptionRegion(doc, 0);
    if (!region) throw Error("Missing code region");
    expect(hasTitle(region)).toBe(false);
    expect(hasDescription(region)).toBe(false);
    expect(region.bundleFrom).toBe(0);
  });

  it("binds explicit title and description markers only", () => {
    const doc = Text.of([
      "Neighbor paragraph",
      "",
      TITLE_MARKER,
      "Initialize **client**",
      "",
      "```rust",
      "let x = 1;",
      "```",
      "",
      DESCRIPTION_OPEN,
      "See the [docs](https://example.com).",
      DESCRIPTION_CLOSE,
      "",
      "After block",
    ]);
    const fenceFrom = doc.toString().indexOf("```rust");
    const region = resolveCodeCaptionRegion(doc, fenceFrom);
    if (!region) throw Error("Missing code region");
    expect(hasTitle(region)).toBe(true);
    expect(hasDescription(region)).toBe(true);
    expect(region.titleFromLine).toBe(4);
    expect(region.descriptionFromLine).toBe(11);
    // Neighbor text is outside the bundle
    expect(region.bundleFrom).toBe(doc.line(3).from);
    expect(doc.sliceString(0, region.bundleFrom)).toContain("Neighbor");
  });

  it("ignores adjacent paragraphs without markers", () => {
    const doc = Text.of([
      "Looks like a title",
      "",
      "```ts",
      "a",
      "```",
      "",
      "Looks like a description",
    ]);
    const region = resolveCodeCaptionRegion(
      doc,
      doc.toString().indexOf("```ts"),
    );
    if (!region) throw Error("Missing code region");
    expect(hasTitle(region)).toBe(false);
    expect(hasDescription(region)).toBe(false);
  });
});

describe("applyCodeCaptions compile pass", () => {
  it("strips markers and classes caption paragraphs", () => {
    const tree: MdastRoot = {
      type: "root",
      children: [
        textParagraph(TITLE_MARKER),
        textParagraph("Initialize client"),
        {
          type: "code",
          lang: "rust",
          value: "let x = 1;",
        },
        textParagraph(DESCRIPTION_OPEN),
        textParagraph("Gateway notes"),
        textParagraph(DESCRIPTION_CLOSE),
        textParagraph("After"),
      ],
    };
    applyCodeCaptions(tree);
    expect(tree.children).toHaveLength(4);
    const title = tree.children[0] as {
      type: string;
      data?: { hProperties?: { className?: string | string[] } };
    };
    const code = tree.children[1];
    const desc = tree.children[2] as {
      type: string;
      data?: { hProperties?: { className?: string | string[] } };
    };
    const after = tree.children[3] as {
      type: string;
      children?: Array<{ value?: string }>;
    };
    expect(title.type).toBe("paragraph");
    expect(title.data?.hProperties?.className).toContain("ld-code-title");
    expect(code?.type).toBe("code");
    expect(desc.data?.hProperties?.className).toContain("ld-code-desc");
    expect(after.children?.[0]?.value).toBe("After");
  });
});
