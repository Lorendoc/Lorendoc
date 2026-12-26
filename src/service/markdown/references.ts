import { dirname, posix } from "node:path";

import type { Definition, Image, Link, Root as MdastRoot } from "mdast";
import type { Container } from "../../shared/markdown/extensions/index.js";

import {
  DIAGNOSTIC_CODES,
  type AssetReference,
  type CompilationContext,
  type Diagnostic,
  type DocumentLink,
} from "./types.js";

const EXTERNAL_SCHEME_PATTERN = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const SAFE_EXTERNAL_SCHEMES = new Set(["http:", "https:", "mailto:"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

export interface ReferencePassResult {
  links: DocumentLink[];
  assets: AssetReference[];
}

export async function resolveReferences(
  tree: MdastRoot,
  diagnostics: Diagnostic[],
  context: CompilationContext | undefined,
): Promise<ReferencePassResult> {
  const links: DocumentLink[] = [];
  const assets: AssetReference[] = [];
  const definitions = new Map<
    string,
    { node: Definition; originalUrl: string }
  >();

  walk(tree, (node) => {
    if (node.type === "definition") {
      const definition = node as Definition;
      definitions.set(definition.identifier.toLowerCase(), {
        node: definition,
        originalUrl: definition.url,
      });
    }
  });

  for (const entry of definitions.values()) {
    const resolved = await rewriteUrl(
      entry.originalUrl,
      diagnostics,
      context,
      entry.node,
    );
    entry.node.url = resolved.href;
  }

  const nodes: Array<
    | { kind: "card"; node: Container }
    | {
        kind: "link" | "linkReference" | "image" | "imageReference";
        node: {
          type: string;
          url?: string;
          identifier?: string;
          position?: { start?: { line?: number; column?: number } };
        };
      }
  > = [];

  walk(tree, (node) => {
    if (node.type === "extension") {
      const container = node as Container;
      if (
        container.name === "card" &&
        typeof container.settings.href === "string"
      ) {
        nodes.push({ kind: "card", node: container });
      }
    }
    if (
      node.type === "link" ||
      node.type === "linkReference" ||
      node.type === "image" ||
      node.type === "imageReference"
    ) {
      nodes.push({
        kind: node.type,
        node,
      });
    }
  });

  for (const entry of nodes) {
    if (entry.kind === "card") {
      const card = entry.node;
      const resolved = await rewriteUrl(
        String(card.settings.href),
        diagnostics,
        context,
        card,
      );
      card.settings.href = resolved.href;
      links.push(resolved.link);
      continue;
    }
    if (entry.kind === "link") {
      const linkNode = entry.node as Link;
      const resolved = await rewriteUrl(
        linkNode.url,
        diagnostics,
        context,
        linkNode,
      );
      linkNode.url = resolved.href;
      links.push(resolved.link);
      continue;
    }

    if (entry.kind === "linkReference") {
      const identifier = String(entry.node.identifier).toLowerCase();
      const definition = definitions.get(identifier);
      if (definition === undefined) {
        continue;
      }
      const resolved = await rewriteUrl(
        definition.originalUrl,
        diagnostics,
        context,
        entry.node,
        { recordDiagnostics: false },
      );
      links.push(resolved.link);
      continue;
    }

    if (entry.kind === "image") {
      const imageNode = entry.node as Image;
      const resolved = await rewriteUrl(
        imageNode.url,
        diagnostics,
        context,
        imageNode,
      );
      imageNode.url = resolved.href;
      assets.push(resolved.asset);
      continue;
    }

    const identifier = String(entry.node.identifier).toLowerCase();
    const definition = definitions.get(identifier);
    if (definition === undefined) {
      continue;
    }
    const resolved = await rewriteUrl(
      definition.originalUrl,
      diagnostics,
      context,
      entry.node,
      { recordDiagnostics: false },
    );
    assets.push(resolved.asset);
  }

  return { links, assets };
}

async function rewriteUrl(
  rawHref: string,
  diagnostics: Diagnostic[],
  context: CompilationContext | undefined,
  node: {
    position?: { start?: { line?: number; column?: number } } | undefined;
  },
  options: { recordDiagnostics?: boolean } = {},
): Promise<{
  href: string;
  link: DocumentLink;
  asset: AssetReference;
}> {
  const recordDiagnostics = options.recordDiagnostics !== false;
  const trimmed = rawHref.trim();
  const position = positionOf(node);

  const push = (diagnostic: Diagnostic): void => {
    if (recordDiagnostics) {
      diagnostics.push(diagnostic);
    }
  };

  if (trimmed.length === 0) {
    return emptyResult(trimmed);
  }

  if (trimmed.startsWith("#")) {
    const fragment = trimmed.slice(1);
    return {
      href: trimmed,
      link: {
        href: trimmed,
        kind: "anchor",
        ...(fragment.length === 0 ? {} : { fragment }),
      },
      asset: { href: trimmed, resolved: false },
    };
  }

  if (EXTERNAL_SCHEME_PATTERN.test(trimmed)) {
    if (!isSafeExternalUrl(trimmed)) {
      push({
        severity: "warning",
        code: DIAGNOSTIC_CODES.UNSAFE_URL,
        message: `Unsafe URL was removed: ${trimmed}`,
        ...position,
      });
      return {
        href: "",
        link: { href: trimmed, kind: "unsafe" },
        asset: { href: trimmed, resolved: false },
      };
    }

    return {
      href: trimmed,
      link: { href: trimmed, kind: "external" },
      asset: { href: trimmed, resolved: true },
    };
  }

  const { pathPart, query, fragment } = splitUrlParts(trimmed);
  if (pathPart.length === 0) {
    return {
      href: trimmed,
      link: {
        href: trimmed,
        kind: "anchor",
        ...(fragment.length === 0 ? {} : { fragment }),
      },
      asset: { href: trimmed, resolved: false },
    };
  }

  const documentPath =
    context === undefined
      ? "content/document.md"
      : `content/${context.fileName}`;
  const resolvedPath = normalizeProjectPath(
    posix.join(dirname(documentPath), pathPart),
  );

  if (resolvedPath.startsWith("assets/images/")) {
    return rewriteAsset(
      trimmed,
      resolvedPath,
      query,
      fragment,
      push,
      context,
      position,
    );
  }

  if (resolvedPath.startsWith("content/") && resolvedPath.endsWith(".md")) {
    return rewritePage(
      trimmed,
      resolvedPath,
      query,
      fragment,
      push,
      context,
      position,
    );
  }

  push({
    severity: "warning",
    code: DIAGNOSTIC_CODES.UNSAFE_URL,
    message: `Relative URL is outside the allowed project targets: ${trimmed}`,
    ...position,
  });
  return emptyResult(trimmed);
}

async function rewriteAsset(
  trimmed: string,
  resolvedPath: string,
  query: string,
  fragment: string,
  push: (diagnostic: Diagnostic) => void,
  context: CompilationContext | undefined,
  position: { line?: number; column?: number },
): Promise<{
  href: string;
  link: DocumentLink;
  asset: AssetReference;
}> {
  const fileName = posix.basename(resolvedPath);
  const extension = posix.extname(fileName).toLowerCase();
  if (
    resolvedPath.includes("..") ||
    !IMAGE_EXTENSIONS.has(extension) ||
    posix.dirname(resolvedPath) !== "assets/images"
  ) {
    push({
      severity: "warning",
      code: DIAGNOSTIC_CODES.UNSAFE_URL,
      message: `Asset path is not allowed: ${trimmed}`,
      ...position,
    });
    return {
      href: "",
      link: { href: trimmed, kind: "unsafe" },
      asset: { href: trimmed, resolved: false },
    };
  }

  if (context === undefined) {
    return {
      href: trimmed,
      link: { href: trimmed, kind: "asset" },
      asset: { href: trimmed, fileName, resolved: false },
    };
  }

  const url = (await context.resolveAssetUrl(fileName)) ?? "";
  if (url.length === 0) {
    push({
      severity: "warning",
      code: DIAGNOSTIC_CODES.MISSING_ASSET,
      message: `Missing or inaccessible asset: ${fileName}`,
      ...position,
    });
    return {
      href: "",
      link: { href: trimmed, kind: "asset" },
      asset: { href: trimmed, fileName, resolved: false },
    };
  }

  const suffix = `${query.length === 0 ? "" : `?${query}`}${fragment.length === 0 ? "" : `#${fragment}`}`;
  return {
    href: `${url}${suffix}`,
    link: { href: trimmed, kind: "asset" },
    asset: { href: trimmed, fileName, resolved: true },
  };
}

async function rewritePage(
  trimmed: string,
  resolvedPath: string,
  query: string,
  fragment: string,
  push: (diagnostic: Diagnostic) => void,
  context: CompilationContext | undefined,
  position: { line?: number; column?: number },
): Promise<{
  href: string;
  link: DocumentLink;
  asset: AssetReference;
}> {
  const fileName = posix.basename(resolvedPath);

  if (context === undefined) {
    return {
      href: trimmed,
      link: {
        href: trimmed,
        kind: "internal",
        ...(fragment.length === 0 ? {} : { fragment }),
      },
      asset: { href: trimmed, resolved: false },
    };
  }

  const page = context.pages.find((entry) => entry.file === fileName);
  if (page === undefined) {
    push({
      severity: "warning",
      code: DIAGNOSTIC_CODES.BROKEN_INTERNAL_LINK,
      message: `Internal link target was not found: ${trimmed}`,
      ...position,
    });
    return {
      href: "",
      link: { href: trimmed, kind: "internal" },
      asset: { href: trimmed, resolved: false },
    };
  }

  return {
    href: await context.resolvePageUrl({
      pageId: page.id,
      query,
      fragment,
    }),
    link: {
      href: trimmed,
      kind: "internal",
      targetPageId: page.id,
      ...(fragment.length === 0 ? {} : { fragment }),
    },
    asset: { href: trimmed, resolved: false },
  };
}

function emptyResult(href: string): {
  href: string;
  link: DocumentLink;
  asset: AssetReference;
} {
  return {
    href: "",
    link: { href, kind: "unsafe" },
    asset: { href, resolved: false },
  };
}

function isSafeExternalUrl(url: string): boolean {
  try {
    if (url.startsWith("//")) {
      return false;
    }
    const parsed = new URL(url);
    return SAFE_EXTERNAL_SCHEMES.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

function splitUrlParts(url: string): {
  pathPart: string;
  query: string;
  fragment: string;
} {
  const hashIndex = url.indexOf("#");
  const queryIndex = url.indexOf("?");
  let cut = url.length;
  if (hashIndex >= 0) {
    cut = Math.min(cut, hashIndex);
  }
  if (queryIndex >= 0) {
    cut = Math.min(cut, queryIndex);
  }

  const pathPart = url.slice(0, cut);
  let query = "";
  let fragment = "";

  if (queryIndex >= 0 && (hashIndex < 0 || queryIndex < hashIndex)) {
    const queryEnd = hashIndex >= 0 ? hashIndex : url.length;
    query = url.slice(queryIndex + 1, queryEnd);
  }
  if (hashIndex >= 0) {
    fragment = url.slice(hashIndex + 1);
  }

  return { pathPart, query, fragment };
}

function normalizeProjectPath(path: string): string {
  return posix.normalize(path).replace(/^\.\//, "");
}

function walk(
  node: { type: string; children?: unknown[] },
  visitor: (node: {
    type: string;
    children?: unknown[];
    url?: string;
    identifier?: string;
    position?: { start?: { line?: number; column?: number } };
  }) => void,
): void {
  visitor(node);
  if (!Array.isArray(node.children)) {
    return;
  }
  for (const child of node.children) {
    if (child !== null && typeof child === "object" && "type" in child) {
      walk(child as { type: string; children?: unknown[] }, visitor);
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
