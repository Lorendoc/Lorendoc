import type { Heading } from "../markdown/types.js";
import type { BuildRoute } from "./types.js";
import { siteRootRelativePath } from "./urls.js";

export interface StaticSearchHeading {
  title: string;
  id: string;
}

export interface StaticSearchEntry {
  title: string;
  path: string;
  breadcrumbs: string[];
  headings: StaticSearchHeading[];
  pageId: string;
  slug: string;
}

export interface StaticSearchIndex {
  projectSlug: string;
  generatedAt: string;
  entries: StaticSearchEntry[];
}

export function buildStaticSearchIndex(options: {
  projectSlug: string;
  routes: BuildRoute[];
  pages: Array<{
    route: BuildRoute;
    breadcrumbTitles: string[];
    headings: Heading[];
  }>;
}): StaticSearchIndex {
  const entries: StaticSearchEntry[] = options.pages.map((page) => ({
    title: page.route.title,
    path: siteRootRelativePath(page.route.url),
    breadcrumbs: page.breadcrumbTitles.slice(0, -1),
    headings: page.headings
      .filter((heading) => heading.level >= 2 && heading.level <= 4)
      .map((heading) => ({
        title: heading.title,
        id: heading.id,
      })),
    pageId: page.route.pageId,
    slug: page.route.slugPath[page.route.slugPath.length - 1] ?? "",
  }));

  return {
    projectSlug: options.projectSlug,
    generatedAt: new Date().toISOString(),
    entries,
  };
}
