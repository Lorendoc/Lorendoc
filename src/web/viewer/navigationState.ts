import type { ViewerNavigationItem } from "./types";

export function collectAncestorIds(
  items: ViewerNavigationItem[],
  pageId: string,
): string[] {
  for (const item of items) {
    if (item.id === pageId) {
      return [];
    }
    if (item.children !== undefined) {
      if (containsPage(item.children, pageId)) {
        return [item.id, ...collectAncestorIds(item.children, pageId)];
      }
    }
  }
  return [];
}

export function containsPage(
  items: ViewerNavigationItem[],
  pageId: string,
): boolean {
  for (const item of items) {
    if (item.id === pageId) {
      return true;
    }
    if (item.children !== undefined && containsPage(item.children, pageId)) {
      return true;
    }
  }
  return false;
}

export function buildViewerHrefFromNavigation(
  items: ViewerNavigationItem[],
  pageId: string,
): string | null {
  for (const item of items) {
    if (item.id === pageId) {
      return item.href;
    }
    if (item.children !== undefined) {
      const nested = buildViewerHrefFromNavigation(item.children, pageId);
      if (nested !== null) {
        return nested;
      }
    }
  }
  return null;
}

/** Build viewer URL from editor navigation pages (slug hierarchy). */
export function buildViewerPathFromPages(
  projectSlug: string,
  pages: Array<{ id: string; slug: string; children?: unknown }>,
  pageId: string | null,
): string {
  if (pageId === null) {
    return `/view/${encodeURIComponent(projectSlug)}`;
  }

  const slugPath = findSlugPath(pages, pageId);
  if (slugPath === null) {
    return `/view/${encodeURIComponent(projectSlug)}`;
  }

  return `/view/${encodeURIComponent(projectSlug)}/${slugPath
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

function findSlugPath(
  pages: Array<{ id: string; slug: string; children?: unknown }>,
  pageId: string,
  ancestors: string[] = [],
): string[] | null {
  for (const page of pages) {
    const path = [...ancestors, page.slug];
    if (page.id === pageId) {
      return path;
    }
    const children = Array.isArray(page.children)
      ? (page.children as Array<{
          id: string;
          slug: string;
          children?: unknown;
        }>)
      : [];
    if (children.length > 0) {
      const nested = findSlugPath(children, pageId, path);
      if (nested !== null) {
        return nested;
      }
    }
  }
  return null;
}
