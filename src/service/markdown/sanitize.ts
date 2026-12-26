import type { Root as MdastRoot, Html, PhrasingContent, Text } from "mdast";
import type { Schema } from "hast-util-sanitize";
import { defaultSchema } from "rehype-sanitize";
import { cardIconClasses } from "./extensions/containers.js";

import { DIAGNOSTIC_CODES, type Diagnostic } from "./types.js";

const CUSTOM_ANCHOR_PATTERN = /\s*\{#([\p{L}][\p{L}\p{N}_:-]*)\}\s*$/u;

export function createSanitizeSchema(): Schema {
  const attributes = { ...(defaultSchema.attributes ?? {}) };
  attributes.details = [
    ...(attributes.details ?? []),
    ["className", "ld-accordion"],
    ["open", true],
  ];
  attributes.div = [
    ...(attributes.div ?? []),
    [
      "className",
      /^ld-callout(?:-(?:note|info|tip|warning|danger|title|body))?$/u,
      /^ld-card(?:-(?:title|body|icon))?$/u,
      /^ld-cards(?:-[1-4])?$/u,
      "ld-accordion-body",
      "ld-tabs",
      "ld-code-tabs",
      "ld-tab-panel",
      "ld-tab-label",
      ...cardIconClasses,
    ],
    ["role", "note"],
    ["ariaLabel"],
    ["ariaHidden", "true"],
  ];

  attributes.code = [...(attributes.code ?? []), ["className", /^language-./]];
  attributes.span = [...(attributes.span ?? []), ["className"], ["style"]];
  attributes.pre = [
    ...(attributes.pre ?? []),
    ["className"],
    ["style"],
    ["tabIndex"],
  ];
  attributes.a = [
    ...(attributes.a ?? []),
    ["className"],
    ["dataPageId"],
    ["ariaDescribedBy"],
    ["ariaLabel"],
  ];
  attributes.h1 = [...(attributes.h1 ?? []), ["id"]];
  attributes.h2 = [...(attributes.h2 ?? []), ["id"]];
  attributes.h3 = [...(attributes.h3 ?? []), ["id"]];
  attributes.h4 = [...(attributes.h4 ?? []), ["id"]];
  attributes.h5 = [...(attributes.h5 ?? []), ["id"]];
  attributes.h6 = [...(attributes.h6 ?? []), ["id"]];
  attributes.li = [...(attributes.li ?? []), ["className"], ["id"]];
  attributes.input = [
    ...(attributes.input ?? []),
    ["disabled", true],
    ["checked", true],
    ["type", "checkbox"],
  ];
  attributes.section = [
    ...(attributes.section ?? []),
    ["className"],
    ["dataFootnotes"],
  ];
  attributes.sup = [...(attributes.sup ?? []), ["className"]];
  attributes.img = [
    ...(attributes.img ?? []),
    ["width", /^\d+$/u],
    ["height", /^\d+$/u],
  ];
  attributes.p = [
    ...(attributes.p ?? []),
    ["className", /^(?:ld-code-title|ld-code-desc)$/u],
  ];
  attributes.blockquote = [
    ...(attributes.blockquote ?? []),
    ["className", /^(?:ld-code-title|ld-code-desc)$/u],
  ];

  return {
    ...defaultSchema,
    attributes,
    protocols: {
      ...defaultSchema.protocols,
      href: ["http", "https", "mailto"],
      src: ["http", "https"],
    },
    // Heading and outline IDs must match published anchors. DOM clobbering is
    // mitigated by reserved IDs and by never allowing raw HTML attributes.
    clobberPrefix: "user-content-",
    clobber: ["name"],
  };
}

export function neutralizeRawHtml(
  tree: MdastRoot,
  diagnostics: Diagnostic[],
): void {
  walk(tree, (node, parent, index) => {
    if (node.type !== "html" || parent === undefined || index === undefined) {
      return;
    }

    const htmlNode = node as Html;
    diagnostics.push({
      severity: "warning",
      code: DIAGNOSTIC_CODES.UNSUPPORTED_HTML,
      message: "Raw HTML is not allowed and was rendered as plain text",
      ...positionOf(htmlNode),
    });

    const replacement: Text = {
      type: "text",
      value: htmlNode.value,
      position: htmlNode.position,
    };

    parent.children[index] = replacement;
  });
}

export function stripCustomAnchorSuffix(children: PhrasingContent[]): {
  children: PhrasingContent[];
  customId?: string;
  invalid?: boolean;
} {
  if (children.length === 0) {
    return { children };
  }

  const cloned = children.map((child) => structuredClone(child));
  const last = cloned.at(-1);
  if (last === undefined || last.type !== "text") {
    return { children: cloned };
  }

  const match = CUSTOM_ANCHOR_PATTERN.exec(last.value);
  if (match === null) {
    const loose = /\s*\{#[^}]*\}\s*$/u.exec(last.value);
    if (loose !== null) {
      return { children: cloned, invalid: true };
    }
    return { children: cloned };
  }

  last.value = last.value.slice(0, match.index).replace(/\s+$/u, "");
  if (last.value.length === 0) {
    cloned.pop();
  }

  const customId = match[1];
  return customId === undefined
    ? { children: cloned }
    : { children: cloned, customId };
}

function walk(
  node: { type: string; children?: unknown[] },
  visitor: (
    node: { type: string; children?: unknown[]; position?: unknown },
    parent: { children: unknown[] } | undefined,
    index: number | undefined,
  ) => void,
  parent?: { children: unknown[] },
  index?: number,
): void {
  visitor(node, parent, index);
  if (!Array.isArray(node.children)) {
    return;
  }

  for (let childIndex = 0; childIndex < node.children.length; childIndex += 1) {
    const child = node.children[childIndex];
    if (child !== null && typeof child === "object" && "type" in child) {
      walk(
        child as { type: string; children?: unknown[] },
        visitor,
        node as { children: unknown[] },
        childIndex,
      );
    }
  }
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
