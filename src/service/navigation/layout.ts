import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { isShortId } from "../storage/ids.js";
import {
  AppError,
  ensureDirectory,
  joinProjectRelativePath,
  pathExists,
} from "../storage/fs.js";
import type {
  NavigationDiagnostic,
  NavigationDocument,
  NavigationSnapshot,
  Page,
  PageNode,
} from "./types.js";
import { MAX_PAGE_DEPTH } from "./types.js";

export function emptyNavigation(): NavigationDocument {
  return {
    schemaVersion: 1,
    items: [],
  };
}

export function clonePages(pages: Page[]): Page[] {
  return pages.map((page) => ({
    id: page.id,
    title: page.title,
    slug: page.slug,
    file: page.file,
    ...(page.children === undefined
      ? {}
      : { children: clonePages(page.children) }),
  }));
}

export function flattenPages(pages: Page[]): Page[] {
  return pages.flatMap((page) => [
    page,
    ...(page.children === undefined ? [] : flattenPages(page.children)),
  ]);
}

export function collectPageIds(pages: Page[]): Set<string> {
  return new Set(flattenPages(pages).map((page) => page.id));
}

export function collectPageFiles(pages: Page[]): Set<string> {
  return new Set(flattenPages(pages).map((page) => page.file));
}

export function findPageById(pages: Page[], pageId: string): Page | undefined {
  for (const page of pages) {
    if (page.id === pageId) {
      return page;
    }
    if (page.children !== undefined) {
      const nested = findPageById(page.children, pageId);
      if (nested !== undefined) {
        return nested;
      }
    }
  }
  return undefined;
}

export function findPageLocation(
  pages: Page[],
  pageId: string,
  parentId: string | null = null,
): { parentId: string | null; index: number; siblings: Page[] } | undefined {
  for (const [index, page] of pages.entries()) {
    if (page.id === pageId) {
      return { parentId, index, siblings: pages };
    }
    if (page.children !== undefined) {
      const nested = findPageLocation(page.children, pageId, page.id);
      if (nested !== undefined) {
        return nested;
      }
    }
  }
  return undefined;
}

export function getChildrenForParent(
  navigation: NavigationDocument,
  parentId: string | null,
): Page[] {
  if (parentId === null) {
    return navigation.items;
  }

  const parent = findPageById(navigation.items, parentId);
  if (parent === undefined) {
    throw new AppError(404, "PAGE_NOT_FOUND", "Parent page not found");
  }

  if (parent.children === undefined) {
    parent.children = [];
  }

  return parent.children;
}

export function extractPage(pages: Page[], pageId: string): Page | undefined {
  for (const [index, page] of pages.entries()) {
    if (page.id === pageId) {
      pages.splice(index, 1);
      return page;
    }
    if (page.children !== undefined) {
      const nested = extractPage(page.children, pageId);
      if (nested !== undefined) {
        if (page.children.length === 0) {
          delete page.children;
        }
        return nested;
      }
    }
  }
  return undefined;
}

export function containsPage(pages: Page[], pageId: string): boolean {
  return findPageById(pages, pageId) !== undefined;
}

export function countPages(pages: Page[]): number {
  return flattenPages(pages).length;
}

export function countDescendants(page: Page): number {
  return page.children === undefined ? 0 : flattenPages(page.children).length;
}

export function pageDepth(
  pages: Page[],
  pageId: string,
  depth = 1,
): number | undefined {
  for (const page of pages) {
    if (page.id === pageId) {
      return depth;
    }
    if (page.children !== undefined) {
      const nested = pageDepth(page.children, pageId, depth + 1);
      if (nested !== undefined) {
        return nested;
      }
    }
  }
  return undefined;
}

export function subtreeHeight(page: Page): number {
  if (page.children === undefined || page.children.length === 0) {
    return 1;
  }
  return 1 + Math.max(...page.children.map((child) => subtreeHeight(child)));
}

export function assertDepthAllowed(
  resultingDepth: number,
  code = "MAX_DEPTH_EXCEEDED",
): void {
  if (resultingDepth > MAX_PAGE_DEPTH) {
    throw new AppError(
      409,
      code,
      `Page nesting cannot exceed ${String(MAX_PAGE_DEPTH)} levels`,
      { maxDepth: MAX_PAGE_DEPTH, resultingDepth },
    );
  }
}

/** Relative project path for a stored page file basename. */
export function contentFileRelativePath(fileName: string): string {
  return joinProjectRelativePath("content", fileName);
}

export function buildPagePaths(pages: Page[]): Map<string, string> {
  const paths = new Map<string, string>();
  for (const page of flattenPages(pages)) {
    paths.set(page.id, contentFileRelativePath(page.file));
  }
  return paths;
}

export function withPageNodes(pages: Page[]): PageNode[] {
  return clonePages(pages);
}

export function assertValidNavigation(navigation: NavigationDocument): void {
  const candidate = navigation as {
    schemaVersion?: number;
    items?: unknown;
  };

  if (candidate.schemaVersion !== 1 || !Array.isArray(candidate.items)) {
    throw new AppError(
      500,
      "INVALID_NAVIGATION",
      "Project navigation metadata is corrupted",
    );
  }
}

export function sanitizeStoredNavigation(
  navigation: NavigationDocument,
): NavigationDocument {
  assertValidNavigation(navigation);

  function clean(pages: Page[]): Page[] {
    return pages.map((page) => {
      if (typeof page.file !== "string" || page.file.length === 0) {
        throw new AppError(
          500,
          "INVALID_NAVIGATION",
          `Page ${page.id} is missing a file name`,
        );
      }
      const cleaned: Page = {
        id: page.id,
        title: page.title,
        slug: page.slug,
        file: page.file,
      };
      if (page.children !== undefined && page.children.length > 0) {
        cleaned.children = clean(page.children);
      }
      return cleaned;
    });
  }

  return {
    schemaVersion: 1,
    items: clean(navigation.items),
  };
}

export async function buildNavigationSnapshot(options: {
  contentRoot: string;
  navigation: NavigationDocument;
}): Promise<NavigationSnapshot> {
  assertValidNavigation(options.navigation);
  const diagnostics: NavigationDiagnostic[] = [];
  const pagePaths = buildPagePaths(options.navigation.items);
  const seenIds = new Set<string>();
  const seenFiles = new Set<string>();

  function validateTree(pages: Page[], depth: number): void {
    for (const page of pages) {
      if (!isShortId(page.id)) {
        diagnostics.push({
          code: "INVALID_METADATA",
          message: `Invalid page id ${page.id}`,
          id: page.id,
        });
      }
      if (seenIds.has(page.id)) {
        diagnostics.push({
          code: "DUPLICATE_ID",
          message: `Duplicate page id ${page.id}`,
          id: page.id,
        });
      }
      seenIds.add(page.id);

      if (typeof page.file !== "string" || !page.file.endsWith(".md")) {
        diagnostics.push({
          code: "INVALID_METADATA",
          message: `Invalid page file for ${page.id}`,
          id: page.id,
        });
      } else if (seenFiles.has(page.file)) {
        diagnostics.push({
          code: "DUPLICATE_FILE",
          message: `Duplicate page file ${page.file}`,
          id: page.id,
          path: contentFileRelativePath(page.file),
        });
      } else {
        seenFiles.add(page.file);
      }

      if (depth > MAX_PAGE_DEPTH) {
        diagnostics.push({
          code: "INVALID_METADATA",
          message: `Page ${page.id} exceeds maximum nesting depth`,
          id: page.id,
        });
      }

      if (page.children !== undefined) {
        validateTree(page.children, depth + 1);
      }
    }
  }

  validateTree(options.navigation.items, 1);

  for (const [pageId, relativePath] of pagePaths) {
    const absolute = join(
      options.contentRoot,
      ...relativePath.replace(/^content\//, "").split("/"),
    );
    if (!(await pathExists(absolute))) {
      diagnostics.push({
        code: "MISSING_FILE",
        message: `Missing Markdown file for page ${pageId}`,
        id: pageId,
        path: relativePath,
      });
    }
  }

  await scanUnknownEntries({
    absoluteDirectory: options.contentRoot,
    knownFiles: seenFiles,
    diagnostics,
  });

  return {
    navigation: options.navigation,
    diagnostics,
    pagePaths,
  };
}

async function scanUnknownEntries(options: {
  absoluteDirectory: string;
  knownFiles: Set<string>;
  diagnostics: NavigationDiagnostic[];
}): Promise<void> {
  if (!(await pathExists(options.absoluteDirectory))) {
    await ensureDirectory(options.absoluteDirectory);
    return;
  }

  const entries = await readdir(options.absoluteDirectory, {
    withFileTypes: true,
  });

  for (const entry of entries) {
    const relativePath = joinProjectRelativePath("content", entry.name);

    if (entry.isDirectory()) {
      options.diagnostics.push({
        code: "UNKNOWN_ENTRY",
        message: `Unknown content directory ${entry.name}`,
        path: relativePath,
      });
      continue;
    }

    if (!entry.isFile()) {
      options.diagnostics.push({
        code: "UNKNOWN_ENTRY",
        message: `Unknown content entry ${entry.name}`,
        path: relativePath,
      });
      continue;
    }

    if (!options.knownFiles.has(entry.name)) {
      options.diagnostics.push({
        code: "UNKNOWN_ENTRY",
        message: `Unknown content file ${entry.name}`,
        path: relativePath,
      });
    }
  }
}
