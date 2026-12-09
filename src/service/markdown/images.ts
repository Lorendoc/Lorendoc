import type { Root as MdastRoot } from "mdast";

/**
 * Obsidian-style image size suffix in alt text:
 * - `caption|200` → width 200
 * - `caption|200x100` → width 200, height 100
 * - `caption|0x200` / `caption|x200` → height 200 only
 */
const SIZE_SUFFIX_PATTERN = /^(.*)\|(\d*)(?:x(\d+))?$/u;

interface ImageLikeNode {
  type: string;
  alt?: string | null | undefined;
  data?: Record<string, unknown> | undefined;
  children?: unknown[];
}

export function applyImageSizes(tree: MdastRoot): void {
  walk(tree as unknown as ImageLikeNode, (node) => {
    if (node.type === "image" || node.type === "imageReference") {
      applyParsedSize(node, node.alt ?? "");
    }
  });
}

function applyParsedSize(node: ImageLikeNode, alt: string): void {
  const parsed = parseSizeSuffix(alt);
  if (parsed === undefined) {
    return;
  }

  node.alt = parsed.alt;
  const existing =
    (node.data?.hProperties as Record<string, string> | undefined) ?? {};
  const hProperties: Record<string, string> = { ...existing };
  if (parsed.width !== undefined) {
    hProperties.width = parsed.width;
  }
  if (parsed.height !== undefined) {
    hProperties.height = parsed.height;
  }
  node.data = {
    ...node.data,
    hProperties,
  };
}

function parseSizeSuffix(alt: string):
  | { alt: string; width?: string; height?: string }
  | undefined {
  const match = SIZE_SUFFIX_PATTERN.exec(alt);
  if (match === null) {
    return undefined;
  }

  const rawCaption = match[1] ?? "";
  const widthPart = match[2];
  const heightPart = match[3];

  const hasExplicitHeight = heightPart !== undefined;
  const widthValue =
    widthPart !== undefined && widthPart.length > 0 ? Number(widthPart) : 0;
  const heightValue =
    heightPart !== undefined && heightPart.length > 0
      ? Number(heightPart)
      : undefined;

  if (!hasExplicitHeight) {
    if (widthPart === undefined || widthPart.length === 0 || widthValue <= 0) {
      return undefined;
    }
    return {
      alt: rawCaption.trimEnd(),
      width: String(widthValue),
    };
  }

  if (heightValue === undefined || heightValue <= 0) {
    return undefined;
  }

  if (widthValue > 0) {
    return {
      alt: rawCaption.trimEnd(),
      width: String(widthValue),
      height: String(heightValue),
    };
  }

  return {
    alt: rawCaption.trimEnd(),
    height: String(heightValue),
  };
}

function walk(
  node: ImageLikeNode,
  visitor: (node: ImageLikeNode) => void,
): void {
  visitor(node);
  if (!Array.isArray(node.children)) {
    return;
  }
  for (const child of node.children) {
    if (child !== null && typeof child === "object" && "type" in child) {
      walk(child as ImageLikeNode, visitor);
    }
  }
}
