import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import type { FastifyBaseLogger } from "fastify";

import {
  compileMarkdown,
  MarkdownCompileError,
  type Heading,
} from "../markdown/index.js";
import {
  contentFileRelativePath,
  findPageById,
  flattenPages,
} from "../navigation/layout.js";
import type { Page } from "../navigation/types.js";
import type { ProjectStore } from "../projects/store.js";
import {
  AppError,
  assertNotSymlink,
  joinProjectRelativePath,
  pathExists,
  readUtf8File,
} from "../storage/fs.js";
import { enhanceViewerHtml } from "./enhance.js";
import {
  buildBreadcrumbs,
  buildPreviousNext,
  buildViewerNavigation,
  findPageBySlugPath,
  walkPagesPreorder,
} from "./tree.js";
import type {
  ViewerEmptyData,
  ViewerErrorData,
  ViewerPageData,
  ViewerResponse,
  ViewerSearchEntry,
  ViewerSearchIndex,
} from "./types.js";
import { buildViewerAssetUrl, pageHref, parseViewerSlugPath } from "./urls.js";

const MAX_SEARCH_CACHE_ENTRIES = 16;

interface SearchCacheEntry {
  signature: string;
  index: ViewerSearchIndex;
}

export class ViewerService {
  private readonly searchCache = new Map<string, SearchCacheEntry>();

  constructor(
    private readonly projects: ProjectStore,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async getPage(
    projectSlug: string,
    rawPath: string | undefined,
  ): Promise<ViewerResponse> {
    const project = await this.projects.readProject(projectSlug);
    const navigation = await this.projects.readNavigation(projectSlug);
    const rootPages = navigation.items;
    const appearance = project.appearance;
    const assetHref = async (name: string | undefined) => {
      if (!name) return undefined;
      const path = await this.projects.resolveProjectPath(
        projectSlug,
        joinProjectRelativePath("assets", "images", name),
      );
      if (!(await pathExists(path))) return undefined;
      await assertNotSymlink(path);
      return buildViewerAssetUrl(projectSlug, name);
    };
    const [logoHref, faviconHref] = await Promise.all([
      assetHref(appearance?.logo),
      assetHref(appearance?.favicon),
    ]);
    const viewerProject = {
      title: project.appearance?.title ?? project.title,
      slug: project.slug,
      ...(appearance && { appearance }),
      ...(logoHref && { logoHref }),
      ...(faviconHref && { faviconHref }),
    };
    const navigationTree = buildViewerNavigation(projectSlug, rootPages);

    if (rootPages.length === 0) {
      const empty: ViewerEmptyData = {
        status: "empty",
        project: viewerProject,
      };
      return empty;
    }

    const slugPath = parseViewerSlugPath(rawPath);
    let page: Page;
    let ancestors: Page[];

    if (slugPath.length === 0) {
      const ordered = walkPagesPreorder(rootPages);
      const first = ordered[0];
      if (first === undefined) {
        const empty: ViewerEmptyData = {
          status: "empty",
          project: viewerProject,
        };
        return empty;
      }
      page = first.page;
      ancestors = first.ancestors;
    } else {
      const match = findPageBySlugPath(rootPages, slugPath);
      if (match === undefined) {
        throw new AppError(404, "PAGE_NOT_FOUND", "Page not found");
      }
      page = match.page;
      ancestors = match.ancestors;
    }

    const breadcrumbs = buildBreadcrumbs(
      projectSlug,
      rootPages,
      page,
      ancestors,
    );
    const { previous, next } = buildPreviousNext(
      projectSlug,
      rootPages,
      page.id,
    );
    const currentHref = pageHref(projectSlug, rootPages, page.id);

    try {
      const source = await this.readPageSource(projectSlug, page);
      const compiled = await this.compilePage(
        projectSlug,
        page,
        rootPages,
        source,
      );
      const html = enhanceViewerHtml(compiled.html);

      const ok: ViewerPageData = {
        status: "ok",
        project: viewerProject,
        navigation: navigationTree,
        page: {
          id: page.id,
          title: page.title,
          href: currentHref,
        },
        article: {
          html,
          headings: compiled.headings,
        },
        breadcrumbs,
        previous,
        next,
      };
      return ok;
    } catch (error) {
      this.logger.error(
        {
          err: error,
          projectSlug,
          pageId: page.id,
        },
        "Viewer page compilation failed",
      );

      const message =
        error instanceof MarkdownCompileError || error instanceof AppError
          ? error.message
          : "Document could not be compiled";

      const failed: ViewerErrorData = {
        status: "error",
        project: viewerProject,
        navigation: navigationTree,
        page: {
          id: page.id,
          title: page.title,
          href: currentHref,
        },
        breadcrumbs,
        message,
      };
      return failed;
    }
  }

  async getSearchIndex(projectSlug: string): Promise<ViewerSearchIndex> {
    const project = await this.projects.readProject(projectSlug);
    const signature = await this.buildSearchSignature(projectSlug);
    const cached = this.searchCache.get(projectSlug);
    if (cached !== undefined && cached.signature === signature) {
      return cached.index;
    }

    const navigation = await this.projects.readNavigation(projectSlug);
    const rootPages = navigation.items;
    const ordered = walkPagesPreorder(rootPages);
    const entries: ViewerSearchEntry[] = [];

    for (const entry of ordered) {
      const breadcrumbs = [...entry.ancestors, entry.page]
        .map((item) => item.title)
        .join(" / ");
      const href = pageHref(projectSlug, rootPages, entry.page.id);
      let headings: Array<{ title: string; href: string }> = [];

      try {
        const source = await this.readPageSource(projectSlug, entry.page);
        const compiled = await this.compilePage(
          projectSlug,
          entry.page,
          rootPages,
          source,
          { highlighting: false },
        );
        headings = compiled.headings.map((heading: Heading) => ({
          title: heading.title,
          href: pageHref(projectSlug, rootPages, entry.page.id, heading.id),
        }));
      } catch (error) {
        this.logger.warn(
          {
            err: error,
            projectSlug,
            pageId: entry.page.id,
          },
          "Viewer search index skipped page",
        );
      }

      entries.push({
        pageId: entry.page.id,
        title: entry.page.title,
        slug: entry.page.slug,
        breadcrumbs,
        href,
        headings,
      });
    }

    const index: ViewerSearchIndex = {
      projectSlug: project.slug,
      generatedAt: new Date().toISOString(),
      entries,
    };

    this.searchCache.set(projectSlug, { signature, index });
    this.trimSearchCache();
    return index;
  }

  private async compilePage(
    projectSlug: string,
    page: Page,
    rootPages: Page[],
    source: string,
    options: { highlighting?: boolean } = {},
  ) {
    const pages = flattenPages(rootPages).map((entry) => ({
      id: entry.id,
      file: entry.file,
    }));

    try {
      return await compileMarkdown(source, {
        highlighting: options.highlighting !== false,
        context: {
          projectSlug,
          pageId: page.id,
          fileName: page.file,
          pages,
          resolvePageUrl: ({ pageId, query, fragment }) => {
            const target = findPageById(rootPages, pageId);
            if (target === undefined) {
              return "";
            }
            const path = pageHref(projectSlug, rootPages, pageId, fragment);
            if (query.length === 0) {
              return path;
            }
            const hashIndex = path.indexOf("#");
            if (hashIndex === -1) {
              return `${path}?${query}`;
            }
            return `${path.slice(0, hashIndex)}?${query}${path.slice(hashIndex)}`;
          },
          resolveAssetUrl: async (fileName) =>
            this.resolveAssetUrl(projectSlug, fileName),
        },
      });
    } catch (error) {
      if (error instanceof MarkdownCompileError) {
        throw new AppError(error.statusCode, error.code, error.message);
      }
      throw error;
    }
  }

  private async readPageSource(
    projectSlug: string,
    page: Page,
  ): Promise<string> {
    const relative = contentFileRelativePath(page.file);
    const absolute = await this.projects.resolveProjectPath(
      projectSlug,
      relative,
    );
    await assertNotSymlink(absolute);
    if (!(await pathExists(absolute))) {
      throw new AppError(404, "PAGE_NOT_FOUND", "Page content file not found");
    }
    return readUtf8File(absolute);
  }

  private async resolveAssetUrl(
    projectSlug: string,
    fileName: string,
  ): Promise<string | undefined> {
    try {
      const relative = joinProjectRelativePath("assets", "images", fileName);
      const absolute = await this.projects.resolveProjectPath(
        projectSlug,
        relative,
      );
      if (!(await pathExists(absolute))) {
        return undefined;
      }
      await assertNotSymlink(absolute);
      return buildViewerAssetUrl(projectSlug, fileName);
    } catch {
      return undefined;
    }
  }

  private async buildSearchSignature(projectSlug: string): Promise<string> {
    const paths = this.projects.getPaths(projectSlug);
    const stamps: string[] = [];

    try {
      const navigationStat = await stat(paths.navigationPath);
      stamps.push(`nav:${String(navigationStat.mtimeMs)}`);
    } catch {
      stamps.push("nav:missing");
    }

    try {
      const contentEntries = await readdir(paths.contentRoot, {
        withFileTypes: true,
      });
      for (const entry of contentEntries) {
        if (!entry.isFile() || !entry.name.endsWith(".md")) {
          continue;
        }
        const fileStat = await stat(join(paths.contentRoot, entry.name));
        stamps.push(`${entry.name}:${String(fileStat.mtimeMs)}`);
      }
    } catch {
      stamps.push("content:missing");
    }

    stamps.sort();
    return stamps.join("|");
  }

  private trimSearchCache(): void {
    while (this.searchCache.size > MAX_SEARCH_CACHE_ENTRIES) {
      const oldest = this.searchCache.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.searchCache.delete(oldest);
    }
  }
}
