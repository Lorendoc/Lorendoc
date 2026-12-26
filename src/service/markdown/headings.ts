import type {
  Heading as MdastHeading,
  PhrasingContent,
  Root as MdastRoot,
  RootContent,
} from "mdast";

import { stripCustomAnchorSuffix } from "./sanitize.js";
import { DIAGNOSTIC_CODES, type Diagnostic, type Heading } from "./types.js";

const RESERVED_IDS = new Set(["root", "create-project-title"]);

export interface HeadingPassResult {
  headings: Heading[];
}

export function applyHeadingAnchors(
  tree: MdastRoot,
  diagnostics: Diagnostic[],
): HeadingPassResult {
  const usedIds = new Set(RESERVED_IDS);
  const headings: Heading[] = [];

  function assign(heading: MdastHeading, include: boolean) {
    const stripped = stripCustomAnchorSuffix(heading.children);
    heading.children = stripped.children;

    if (stripped.invalid === true) {
      diagnostics.push({
        severity: "warning",
        code: DIAGNOSTIC_CODES.INVALID_ANCHOR,
        message: "Heading custom anchor is invalid and was left as text",
        ...positionOf(heading),
      });
    }

    const title = phrasingToPlainText(heading.children).trim();
    let requestedId =
      stripped.customId ??
      (title.length === 0 ? "section" : slugifyHeading(title));

    if (!isValidAnchorId(requestedId)) {
      diagnostics.push({
        severity: "warning",
        code: DIAGNOSTIC_CODES.INVALID_ANCHOR,
        message: `Heading anchor "${requestedId}" is invalid`,
        ...positionOf(heading),
      });
      requestedId = slugifyHeading(title.length === 0 ? "section" : title);
    }

    const uniqueId = uniquifyId(requestedId, usedIds, diagnostics, heading);
    usedIds.add(uniqueId);

    const existingData = heading.data ?? {};
    heading.data = {
      ...existingData,
      hProperties: {
        ...(existingData.hProperties ?? {}),
        id: uniqueId,
      },
    };

    if (include)
      headings.push({
        id: uniqueId,
        title: title.length === 0 ? "" : title,
        level: heading.depth,
      });
  }

  // Reserve document anchors before assigning local anchors inside containers.
  for (const node of tree.children)
    if (node.type === "heading") assign(node, true);
  function visit(nodes: RootContent[], inside = false) {
    for (const node of nodes) {
      if (inside && node.type === "heading") assign(node, false);
      if ("children" in node)
        visit(node.children, inside || node.type === "extension");
    }
  }
  visit(tree.children);
  return { headings };
}

export function slugifyHeading(value: string): string {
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

export function isValidAnchorId(value: string): boolean {
  return /^[\p{L}][\p{L}\p{N}_:-]*$/u.test(value);
}

function uniquifyId(
  base: string,
  usedIds: Set<string>,
  diagnostics: Diagnostic[],
  heading: { position?: MdastHeading["position"] },
): string {
  if (!usedIds.has(base)) {
    return base;
  }

  diagnostics.push({
    severity: "warning",
    code: DIAGNOSTIC_CODES.DUPLICATE_ANCHOR,
    message: `Duplicate heading anchor "${base}" was renamed`,
    ...positionOf(heading),
  });

  let suffix = 1;
  while (usedIds.has(`${base}-${String(suffix)}`)) {
    suffix += 1;
  }

  return `${base}-${String(suffix)}`;
}

export function phrasingToPlainText(nodes: PhrasingContent[]): string {
  let text = "";
  for (const node of nodes) {
    switch (node.type) {
      case "text":
      case "inlineCode":
        text += node.value;
        break;
      case "break":
        text += " ";
        break;
      case "image":
      case "imageReference":
        text += node.alt ?? "";
        break;
      case "footnoteReference":
        break;
      default:
        if ("children" in node && Array.isArray(node.children)) {
          text += phrasingToPlainText(node.children);
        }
        break;
    }
  }
  return text;
}

function positionOf(node: {
  position?: { start?: { line?: number; column?: number } } | undefined;
}): { line?: number; column?: number } {
  const line = node.position?.start?.line;
  const column = node.position?.start?.column;
  return {
    ...(line === undefined ? {} : { line }),
    ...(column === undefined ? {} : { column }),
  };
}
