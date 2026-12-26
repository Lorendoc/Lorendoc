import type { Element, Root } from "hast";
import {
  highlightedLines,
  type Fence,
} from "../../../shared/markdown/extensions/index.js";

// Shiki replaces the code children. Match the retained pre by source offset,
// never by ordinal (indented code and footnotes can change output order).
export function applyFenceDisplay(tree: Root, fences: Fence[]) {
  const byOffset = new Map(
    fences
      .filter(
        (f) =>
          f.diagram ||
          f.title ||
          f.wrap ||
          f.lineNumbers ||
          f.highlights.length,
      )
      .map((f) => [f.opening.from, f]),
  );
  if (!byOffset.size) return;
  function visit(parent: Root | Element) {
    for (const child of parent.children) {
      if (child.type !== "element") continue;
      if (child.tagName !== "pre") {
        visit(child);
        continue;
      }
      const fence = byOffset.get(child.position?.start.offset ?? -1);
      if (!fence) continue;
      if (fence.diagram)
        child.properties.className = ["ld-mermaid", "language-mermaid"];
      const code = child.children.find(
        (n): n is Element => n.type === "element" && n.tagName === "code",
      );
      if (!code) continue;
      const existing = code.properties.className;
      code.properties.className = [
        ...(Array.isArray(existing) ? existing : []),
        "ld-code-lines",
        ...(fence.wrap ? ["ld-code-wrap"] : []),
      ];
      const highlight = highlightedLines(fence);
      const styled = code.children.filter(
        (c): c is Element => c.type === "element" && c.tagName === "span",
      );
      const lines = fence.node.value.split(/\r\n?|\n/u);
      if (fence.lineNumbers)
        code.properties.style =
          "--ld-digits:" +
          String(String(fence.start + lines.length - 1).length);
      code.children = [];
      for (const [index, value] of lines.entries()) {
        const line: Element = styled[index] ?? {
          type: "element",
          tagName: "span",
          properties: {},
          children: [{ type: "text", value }],
        };
        delete line.properties.class;
        line.properties.className = [
          "line",
          "ld-code-line",
          ...(highlight.has(index + 1) ? ["ld-code-highlight"] : []),
        ];
        if (fence.lineNumbers)
          line.properties.dataLine = String(fence.start + index);
        if (index) code.children.push({ type: "text", value: "\n" });
        code.children.push(line);
      }
    }
  }
  visit(tree);
}
