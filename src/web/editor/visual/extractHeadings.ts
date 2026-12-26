import { parseExtensions } from "../../../shared/markdown/extensions/index.js";

import { stripCustomAnchorSuffix } from "./anchors";

export interface ExtractedHeading {
  id: string;
  title: string;
  level: number;
}

function slugifyHeading(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]+/gu, "")
    .replace(/[\s_]+/gu, "-")
    .replace(/-+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return normalized.length === 0 ? "section" : normalized;
}

function phrasingText(nodes: unknown[]): string {
  let text = "";
  for (const node of nodes) {
    if (node === null || typeof node !== "object" || !("type" in node)) {
      continue;
    }
    const current = node as {
      type: string;
      value?: string;
      children?: unknown[];
      alt?: string;
    };
    if (
      current.type === "text" ||
      current.type === "inlineCode" ||
      current.type === "code"
    ) {
      text += current.value ?? "";
      continue;
    }
    if (current.type === "image" || current.type === "imageReference") {
      text += current.alt ?? "";
      continue;
    }
    if (Array.isArray(current.children)) {
      text += phrasingText(current.children);
    }
  }
  return text;
}

export function extractHeadingsFromMarkdown(
  source: string,
): ExtractedHeading[] {
  const { tree } = parseExtensions(source);
  const used = new Set<string>();
  const headings: ExtractedHeading[] = [];

  for (const node of tree.children) {
    if (node.type !== "heading") {
      continue;
    }
    const rawTitle = phrasingText(node.children);
    const stripped = stripCustomAnchorSuffix(rawTitle);
    const title = stripped.text.trim();
    let id = stripped.customAnchor ?? slugifyHeading(title);
    if (used.has(id)) {
      let suffix = 1;
      while (used.has(`${id}-${String(suffix)}`)) {
        suffix += 1;
      }
      id = `${id}-${String(suffix)}`;
    }
    used.add(id);
    headings.push({
      id,
      title,
      level: node.depth,
    });
  }

  return headings;
}
