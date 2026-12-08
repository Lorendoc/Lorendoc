import type { Page } from "../navigation/types.js";

export function buildViewerProjectPath(projectSlug: string): string {
  return `/view/${encodeURIComponent(projectSlug)}`;
}

export function buildViewerPageHref(
  projectSlug: string,
  slugPath: string[],
  fragment = "",
): string {
  const base = buildViewerProjectPath(projectSlug);
  if (slugPath.length === 0) {
    return fragment.length === 0
      ? base
      : `${base}#${encodeURIComponent(fragment)}`;
  }

  const path = slugPath.map((segment) => encodeURIComponent(segment)).join("/");
  const href = `${base}/${path}`;
  return fragment.length === 0
    ? href
    : `${href}#${encodeURIComponent(fragment)}`;
}

export function buildViewerAssetUrl(
  projectSlug: string,
  fileName: string,
): string {
  return `/api/v1/projects/${encodeURIComponent(projectSlug)}/assets/${encodeURIComponent(fileName)}/file`;
}

/** Build the canonical slug path from root to the given page. */
export function buildSlugPath(
  pages: Page[],
  pageId: string,
  ancestors: string[] = [],
): string[] | undefined {
  for (const page of pages) {
    const path = [...ancestors, page.slug];
    if (page.id === pageId) {
      return path;
    }
    if (page.children !== undefined) {
      const nested = buildSlugPath(page.children, pageId, path);
      if (nested !== undefined) {
        return nested;
      }
    }
  }
  return undefined;
}

export function pageHref(
  projectSlug: string,
  pages: Page[],
  pageId: string,
  fragment = "",
): string {
  const slugPath = buildSlugPath(pages, pageId) ?? [];
  return buildViewerPageHref(projectSlug, slugPath, fragment);
}

export function parseViewerSlugPath(rawPath: string | undefined): string[] {
  if (rawPath === undefined || rawPath.trim().length === 0) {
    return [];
  }

  return rawPath
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .filter((segment) => segment !== "." && segment !== "..");
}
