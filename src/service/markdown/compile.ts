import type { Root as HastRoot } from "hast";
import type { Root as MdastRoot, RootContent } from "mdast";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { parseExtensions } from "../../shared/markdown/extensions/index.js";
import { extensionHandler, extensionTitle } from "./extensions/render.js";
import { applyFenceDisplay } from "./extensions/codeMetadata.js";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

import { applyCodeCaptions } from "./codeCaptions.js";
import { applyHeadingAnchors, phrasingToPlainText } from "./headings.js";
import { applySyntaxHighlighting } from "./highlight.js";
import { applyImageSizes } from "./images.js";
import { resolveReferences } from "./references.js";
import { createSanitizeSchema, neutralizeRawHtml } from "./sanitize.js";
import {
  DIAGNOSTIC_CODES,
  MAX_MARKDOWN_BYTES,
  type CompiledDocument,
  type CompileOptions,
  type Diagnostic,
} from "./types.js";

export class MarkdownCompileError extends Error {
  code: string;
  statusCode: number;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function compileMarkdown(
  source: string,
  options: CompileOptions = {},
): Promise<CompiledDocument> {
  const sourceBytes = Buffer.byteLength(source, "utf8");
  if (sourceBytes > MAX_MARKDOWN_BYTES) {
    throw new MarkdownCompileError(
      400,
      DIAGNOSTIC_CODES.DOCUMENT_TOO_LARGE,
      `Markdown source exceeds the ${String(MAX_MARKDOWN_BYTES)} byte limit`,
    );
  }

  const {
    tree: mdast,
    diagnostics: warnings,
    fences,
  } = parseExtensions(source);
  const diagnostics: Diagnostic[] = warnings.map(
    ({ severity, code, message, line, column }) => ({
      severity,
      code,
      message,
      line,
      column,
    }),
  );
  const highlighting = options.highlighting !== false;

  neutralizeRawHtml(mdast, diagnostics);
  applyImageSizes(mdast);
  applyCodeCaptions(
    mdast,
    new Map(fences.map((f) => [f.node, f])),
    diagnostics,
  );
  const { headings } = applyHeadingAnchors(mdast, diagnostics);
  const { links, assets } = await resolveReferences(
    mdast,
    diagnostics,
    options.context,
  );
  const plainText = extractPlainText(mdast);

  const hast: HastRoot = await unified()
    .use(remarkRehype, {
      allowDangerousHtml: false,
      handlers: { extension: extensionHandler(source, diagnostics) },
    })
    .run(mdast);

  const sanitized: HastRoot = await unified()
    .use(rehypeSanitize, createSanitizeSchema())
    .run(hast);

  if (highlighting) {
    await applySyntaxHighlighting(sanitized, diagnostics);
  }

  applyFenceDisplay(sanitized, fences);
  attachInternalLinkData(sanitized, links);

  const html = unified()
    .use(rehypeStringify, { allowDangerousHtml: false })
    .stringify(sanitized);

  return {
    html,
    headings,
    links,
    assets,
    plainText,
    diagnostics,
  };
}

function extractPlainText(tree: MdastRoot): string {
  const blocks: string[] = [];

  for (const node of tree.children) {
    const text = blockToPlainText(node).trim();
    if (text.length > 0) {
      blocks.push(text);
    }
  }

  return blocks.join("\n\n");
}

function blockToPlainText(node: RootContent): string {
  switch (node.type) {
    case "extension":
      return [extensionTitle(node), ...node.children.map(blockToPlainText)]
        .filter(Boolean)
        .join("\n");
    case "heading":
    case "paragraph":
      return phrasingToPlainText(node.children);
    case "blockquote":
      return node.children.map((child) => blockToPlainText(child)).join("\n");
    case "list":
      return node.children
        .map((item) =>
          item.children.map((child) => blockToPlainText(child)).join(" "),
        )
        .join("\n");
    case "code":
      return node.value;
    case "table":
      return node.children
        .map((row) =>
          row.children
            .map((cell) => phrasingToPlainText(cell.children))
            .join(" "),
        )
        .join("\n");
    case "thematicBreak":
      return "";
    case "html":
      return node.value;
    case "footnoteDefinition":
      return node.children.map((child) => blockToPlainText(child)).join("\n");
    default:
      if ("children" in node && Array.isArray(node.children)) {
        return (node.children as RootContent[])
          .map((child) => blockToPlainText(child))
          .join(" ");
      }
      return "";
  }
}

function attachInternalLinkData(
  tree: HastRoot,
  links: CompiledDocument["links"],
): void {
  const byHref = new Map(
    links
      .filter(
        (link) => link.kind === "internal" && link.targetPageId !== undefined,
      )
      .map((link) => [link.href, link.targetPageId as string]),
  );

  walkHast(tree, (node) => {
    if (node.type !== "element" || node.tagName !== "a") {
      return;
    }
    const href = node.properties?.href;
    if (typeof href !== "string") {
      return;
    }
    // Match against original markdown href stored earlier is unavailable after
    // rewrite. Instead detect editor page URLs via data attribute from context
    // rewrite: resolvePageUrl returns /projects/.../pages/:id
    const match = /^\/projects\/[^/]+\/pages\/([^/#?]+)/u.exec(href);
    if (match?.[1] !== undefined) {
      node.properties = {
        ...node.properties,
        dataPageId: decodeURIComponent(match[1]),
      };
      return;
    }

    const target = byHref.get(href);
    if (target !== undefined) {
      node.properties = {
        ...node.properties,
        dataPageId: target,
      };
    }
  });
}

function walkHast(
  node: unknown,
  visitor: (node: {
    type: string;
    tagName?: string;
    properties?: Record<string, unknown>;
    children?: unknown[];
  }) => void,
): void {
  if (node === null || typeof node !== "object" || !("type" in node)) {
    return;
  }
  const current = node as {
    type: string;
    tagName?: string;
    properties?: Record<string, unknown>;
    children?: unknown[];
  };
  visitor(current);
  if (Array.isArray(current.children)) {
    for (const child of current.children) {
      walkHast(child, visitor);
    }
  }
}
