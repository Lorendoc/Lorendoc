import type { Page } from "../navigation/types.js";
import { flattenPages } from "../navigation/layout.js";
import type { ViewerLink, ViewerNavigationItem } from "./types.js";
import { pageHref } from "./urls.js";

export type PageHrefBuilder = (pageId: string, fragment?: string) => string;

export interface FlatViewerPage {
  page: Page;
  slugPath: string[];
  ancestors: Page[];
}

/** Preorder walk: parent before children. */
export function walkPagesPreorder(
  pages: Page[],
  ancestors: Page[] = [],
): FlatViewerPage[] {
  const result: FlatViewerPage[] = [];

  for (const page of pages) {
    const slugPath = [...ancestors.map((item) => item.slug), page.slug];
    result.push({ page, slugPath, ancestors });
    if (page.children !== undefined && page.children.length > 0) {
      result.push(...walkPagesPreorder(page.children, [...ancestors, page]));
    }
  }

  return result;
}

export function findPageBySlugPath(
  pages: Page[],
  slugPath: string[],
): { page: Page; ancestors: Page[] } | undefined {
  if (slugPath.length === 0) {
    return undefined;
  }

  let currentPages = pages;
  const ancestors: Page[] = [];

  for (let index = 0; index < slugPath.length; index += 1) {
    const slug = slugPath[index];
    if (slug === undefined) {
      return undefined;
    }

    const match = currentPages.find((page) => page.slug === slug);
    if (match === undefined) {
      return undefined;
    }

    if (index === slugPath.length - 1) {
      return { page: match, ancestors };
    }

    ancestors.push(match);
    currentPages = match.children ?? [];
  }

  return undefined;
}

export function buildViewerNavigation(
  projectSlug: string,
  pages: Page[],
  rootPages: Page[] = pages,
  hrefForPage: PageHrefBuilder = (pageId, fragment = "") =>
    pageHref(projectSlug, rootPages, pageId, fragment),
): ViewerNavigationItem[] {
  return pages.map((page) => {
    const item: ViewerNavigationItem = {
      id: page.id,
      title: page.title,
      href: hrefForPage(page.id),
    };

    if (page.children !== undefined && page.children.length > 0) {
      item.children = buildViewerNavigation(
        projectSlug,
        page.children,
        rootPages,
        hrefForPage,
      );
    }

    return item;
  });
}

export function buildBreadcrumbs(
  projectSlug: string,
  rootPages: Page[],
  page: Page,
  ancestors: Page[],
  hrefForPage: PageHrefBuilder = (pageId, fragment = "") =>
    pageHref(projectSlug, rootPages, pageId, fragment),
): ViewerLink[] {
  const chain = [...ancestors, page];
  return chain.map((entry) => ({
    title: entry.title,
    href: hrefForPage(entry.id),
  }));
}

export function buildPreviousNext(
  projectSlug: string,
  rootPages: Page[],
  pageId: string,
  hrefForPage: PageHrefBuilder = (id, fragment = "") =>
    pageHref(projectSlug, rootPages, id, fragment),
): { previous: ViewerLink | null; next: ViewerLink | null } {
  const ordered = walkPagesPreorder(rootPages);
  const index = ordered.findIndex((entry) => entry.page.id === pageId);
  if (index < 0) {
    return { previous: null, next: null };
  }

  const previousEntry = index > 0 ? ordered[index - 1] : undefined;
  const nextEntry = index < ordered.length - 1 ? ordered[index + 1] : undefined;

  return {
    previous:
      previousEntry === undefined
        ? null
        : {
            title: previousEntry.page.title,
            href: hrefForPage(previousEntry.page.id),
          },
    next:
      nextEntry === undefined
        ? null
        : {
            title: nextEntry.page.title,
            href: hrefForPage(nextEntry.page.id),
          },
  };
}

export function firstPage(pages: Page[]): Page | undefined {
  const ordered = walkPagesPreorder(pages);
  return ordered[0]?.page;
}

export function collectAncestorIds(pages: Page[], pageId: string): string[] {
  for (const page of pages) {
    if (page.id === pageId) {
      return [];
    }
    if (page.children !== undefined) {
      if (flattenPages(page.children).some((child) => child.id === pageId)) {
        return [page.id, ...collectAncestorIds(page.children, pageId)];
      }
    }
  }
  return [];
}
