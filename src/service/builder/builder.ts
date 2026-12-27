import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { FastifyBaseLogger } from "fastify";

import {
  compileMarkdown,
  MarkdownCompileError,
  type CompiledDocument,
  type Heading,
} from "../markdown/index.js";
import { flattenPages } from "../navigation/layout.js";
import type { Page } from "../navigation/types.js";
import type { ProjectStore } from "../projects/store.js";
import {
  AppError,
  assertNotSymlink,
  ensureDirectory,
  pathExists,
  readUtf8File,
  withProjectLock,
} from "../storage/fs.js";
import { enhanceViewerHtml } from "../viewer/enhance.js";
import {
  buildBreadcrumbs,
  buildPreviousNext,
  buildViewerNavigation,
  walkPagesPreorder,
} from "../viewer/tree.js";
import { copyAssetsToStaging, listProjectImageAssets } from "./assets.js";
import { buildRootRedirectHtml, wrapStaticHtml } from "./document.js";
import { fingerprintFromSnapshot } from "./fingerprint.js";
import { findRouteByPageId, generateRouteMap } from "./routes-map.js";
import {
  buildOutputPath,
  buildStagingPath,
  cleanupStaging,
  replaceBuildDirectory,
} from "./replace.js";
import { renderStaticPage } from "./renderer.js";
import {
  applyFailedAttempt,
  applyRunningAttempt,
  applySuccessfulAttempt,
  buildDirectoryAvailable,
  computeFreshness,
  directorySizeBytes,
  displayOutputDirectory,
  emptyMetadata,
  interruptStaleRunningAttempts,
  metadataToReport,
  readBuildMetadata,
  writeBuildMetadata,
} from "./report.js";
import { buildStaticSearchIndex } from "./search.js";
import {
  BUILD_DIAGNOSTIC_CODES,
  toBuildDiagnostic,
  type BuildDiagnostic,
  type BuildMetadataDocument,
  type BuildReport,
  type BuildResult,
  type BuildRoute,
  type BuildSnapshot,
  type BuildSnapshotPage,
} from "./types.js";
import { relativeUrl } from "./urls.js";
import { validateGeneratedWebsite } from "./validation.js";

const COMPILE_CONCURRENCY = 4;
const BLOCKING_MARKDOWN_CODES = new Set([
  "BROKEN_INTERNAL_LINK",
  "MISSING_ASSET",
]);

const buildLocks = new Map<string, Promise<void>>();
const inMemoryBuilding = new Set<string>();
const inMemoryMetadata = new Map<string, BuildMetadataDocument>();

export class BuilderService {
  constructor(
    private readonly projects: ProjectStore,
    private readonly dataRoot: string,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async initialize(): Promise<void> {
    await ensureDirectory(join(this.dataRoot, "builds"));
    await ensureDirectory(join(this.dataRoot, "build-reports"));
  }

  isBuildRunning(projectSlug: string): boolean {
    return buildLocks.has(projectSlug) || inMemoryBuilding.has(projectSlug);
  }

  async getBuildStatus(projectSlug: string): Promise<BuildReport> {
    const project = await this.projects.readProject(projectSlug);
    let metadata =
      inMemoryMetadata.get(projectSlug) ??
      (await readBuildMetadata(this.dataRoot, projectSlug));

    if (metadata !== null) {
      const interrupted = interruptStaleRunningAttempts(metadata);
      if (interrupted !== metadata && !inMemoryBuilding.has(projectSlug)) {
        metadata = interrupted;
        await writeBuildMetadata(this.dataRoot, metadata);
        inMemoryMetadata.set(projectSlug, metadata);
      }
    }

    const buildAvailable = await buildDirectoryAvailable(
      this.dataRoot,
      projectSlug,
    );

    let currentSourceHash: string | null = null;
    try {
      const hash = await withProjectLock(projectSlug, async () => {
        const snapshot = await this.loadSnapshot(projectSlug);
        return fingerprintFromSnapshot(snapshot);
      });
      currentSourceHash = hash;
    } catch {
      // Freshness falls back to unknown when the snapshot cannot be hashed.
    }

    const freshness = computeFreshness({
      buildAvailable,
      lastSuccessfulBuild: metadata?.lastSuccessfulBuild ?? null,
      currentSourceHash,
    });

    return metadataToReport({
      metadata,
      projectSlug,
      projectTitle: project.title,
      buildAvailable,
      freshness,
      inMemoryBuilding: inMemoryBuilding.has(projectSlug),
    });
  }

  async buildProject(projectSlug: string): Promise<BuildResult> {
    if (buildLocks.has(projectSlug)) {
      throw new AppError(
        409,
        BUILD_DIAGNOSTIC_CODES.BUILD_ALREADY_RUNNING,
        "A build is already running for this project",
      );
    }

    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    buildLocks.set(projectSlug, gate);

    const started = Date.now();
    const startedAt = new Date(started).toISOString();
    const previousExists = await buildDirectoryAvailable(
      this.dataRoot,
      projectSlug,
    );

    try {
      const project = await this.projects.readProject(projectSlug);
      let metadata =
        (await readBuildMetadata(this.dataRoot, projectSlug)) ??
        emptyMetadata(projectSlug, project.title);
      metadata = interruptStaleRunningAttempts(metadata);
      metadata = applyRunningAttempt(metadata, startedAt);
      inMemoryBuilding.add(projectSlug);
      inMemoryMetadata.set(projectSlug, metadata);
      await writeBuildMetadata(this.dataRoot, metadata);

      this.logger.info({ projectSlug }, "Build started");

      const snapshot = await withProjectLock(projectSlug, async () =>
        this.loadSnapshot(projectSlug),
      );
      const sourceHash = await fingerprintFromSnapshot(snapshot);

      if (snapshot.pages.length === 0) {
        const result = failedResult({
          projectSlug,
          projectTitle: snapshot.projectTitle,
          durationMs: Date.now() - started,
          errors: [
            {
              severity: "error",
              code: BUILD_DIAGNOSTIC_CODES.EMPTY_PROJECT,
              message: "Cannot build an empty project",
            },
          ],
          hasPreviousBuild: previousExists,
        });
        await this.persistFailedAttempt(projectSlug, result, startedAt);
        this.logger.warn({ projectSlug }, "Build failed");
        return result;
      }

      const pages = snapshotPagesToNavigation(snapshot.pages);
      const routeMap = generateRouteMap(pages);
      if (routeMap.errors.length > 0) {
        const result = failedResult({
          projectSlug,
          projectTitle: snapshot.projectTitle,
          durationMs: Date.now() - started,
          errors: routeMap.errors,
          hasPreviousBuild: previousExists,
        });
        await this.persistFailedAttempt(projectSlug, result, startedAt);
        this.logger.warn(
          { projectSlug, errors: routeMap.errors.length },
          "Build failed",
        );
        return result;
      }

      const stagingRoot = buildStagingPath(this.dataRoot, projectSlug);
      await ensureDirectory(stagingRoot);

      try {
        const compileResult = await this.compileAllPages({
          snapshot,
          pages,
          routes: routeMap.routes,
          stagingRoot,
        });

        if (compileResult.errors.length > 0) {
          await cleanupStaging(stagingRoot);
          const result = failedResult({
            projectSlug,
            projectTitle: snapshot.projectTitle,
            durationMs: Date.now() - started,
            errors: compileResult.errors,
            warnings: compileResult.warnings,
            pageCount: routeMap.routes.length,
            assetCount: snapshot.assets.length,
            hasPreviousBuild: previousExists,
          });
          await this.persistFailedAttempt(projectSlug, result, startedAt);
          this.logger.warn(
            {
              projectSlug,
              errors: result.errors.length,
              warnings: result.warnings.length,
            },
            "Build failed",
          );
          return result;
        }

        const assetCopyErrors = await copyAssetsToStaging(
          stagingRoot,
          snapshot.assets,
        );
        if (assetCopyErrors.length > 0) {
          await cleanupStaging(stagingRoot);
          const result = failedResult({
            projectSlug,
            projectTitle: snapshot.projectTitle,
            durationMs: Date.now() - started,
            errors: assetCopyErrors,
            warnings: compileResult.warnings,
            pageCount: routeMap.routes.length,
            assetCount: snapshot.assets.length,
            hasPreviousBuild: previousExists,
          });
          await this.persistFailedAttempt(projectSlug, result, startedAt);
          return result;
        }

        await this.copyViewerRuntime(stagingRoot);

        const searchIndex = buildStaticSearchIndex({
          projectSlug,
          routes: routeMap.routes,
          pages: compileResult.searchPages,
        });
        await mkdir(join(stagingRoot, "static"), { recursive: true });
        await writeFile(
          join(stagingRoot, "static", "search.json"),
          `${JSON.stringify(searchIndex, null, 2)}\n`,
          "utf8",
        );

        const firstRoute = routeMap.routes[0];
        if (firstRoute === undefined) {
          throw new AppError(
            400,
            BUILD_DIAGNOSTIC_CODES.EMPTY_PROJECT,
            "Cannot build an empty project",
          );
        }
        await writeFile(
          join(stagingRoot, "index.html"),
          buildRootRedirectHtml(
            relativeUrl([], firstRoute.url),
            snapshot.appearance?.title ?? snapshot.projectTitle,
            relativeUrl(
              [],
              snapshot.assets.find(
                ({ fileName }) => fileName === snapshot.appearance?.favicon,
              )?.relativePath ?? "/static/favicon.ico",
            ),
          ),
          "utf8",
        );

        const validationErrors = await validateGeneratedWebsite({
          stagingRoot,
          routes: routeMap.routes,
          assetRelativePaths: snapshot.assets.map(
            (asset) => asset.relativePath,
          ),
        });
        if (validationErrors.length > 0) {
          await cleanupStaging(stagingRoot);
          const result = failedResult({
            projectSlug,
            projectTitle: snapshot.projectTitle,
            durationMs: Date.now() - started,
            errors: validationErrors,
            warnings: compileResult.warnings,
            pageCount: routeMap.routes.length,
            assetCount: snapshot.assets.length,
            hasPreviousBuild: previousExists,
          });
          await this.persistFailedAttempt(projectSlug, result, startedAt);
          this.logger.warn({ projectSlug }, "Build failed");
          return result;
        }

        const replaceResult = await replaceBuildDirectory({
          dataRoot: this.dataRoot,
          projectSlug,
          stagingRoot,
        });
        if (replaceResult.errors.length > 0) {
          await cleanupStaging(stagingRoot);
          const result = failedResult({
            projectSlug,
            projectTitle: snapshot.projectTitle,
            durationMs: Date.now() - started,
            errors: replaceResult.errors,
            warnings: compileResult.warnings,
            pageCount: routeMap.routes.length,
            assetCount: snapshot.assets.length,
            hasPreviousBuild: previousExists || replaceResult.previousPreserved,
          });
          await this.persistFailedAttempt(projectSlug, result, startedAt);
          this.logger.warn({ projectSlug }, "Build failed");
          return result;
        }

        const durationMs = Date.now() - started;
        const sizeBytes = await directorySizeBytes(
          buildOutputPath(this.dataRoot, projectSlug),
        );
        const status =
          compileResult.warnings.length > 0
            ? "completed_with_warnings"
            : "success";
        const result: BuildResult = {
          projectSlug,
          projectTitle: snapshot.projectTitle,
          status,
          pageCount: routeMap.routes.length,
          assetCount: snapshot.assets.length,
          durationMs,
          outputDirectory: displayOutputDirectory(projectSlug),
          warnings: compileResult.warnings,
          errors: [],
          hasPreviousBuild: true,
          finishedAt: new Date().toISOString(),
          sizeBytes,
          sourceHash,
          freshness: "up_to_date",
        };
        await this.persistSuccessfulAttempt(
          projectSlug,
          result,
          sourceHash,
          sizeBytes,
        );
        this.logger.info(
          {
            projectSlug,
            pageCount: result.pageCount,
            assetCount: result.assetCount,
            durationMs,
            warnings: result.warnings.length,
          },
          "Build completed",
        );
        return result;
      } catch (error) {
        await cleanupStaging(stagingRoot).catch(() => undefined);
        throw error;
      }
    } catch (error) {
      const durationMs = Date.now() - started;
      const diagnostic = toCaughtDiagnostic(error);
      const projectTitle =
        inMemoryMetadata.get(projectSlug)?.projectTitle ?? projectSlug;
      const result = failedResult({
        projectSlug,
        projectTitle,
        durationMs,
        errors: [diagnostic],
        hasPreviousBuild: previousExists,
      });
      await this.persistFailedAttempt(projectSlug, result, startedAt);
      this.logger.error(
        { err: error, projectSlug, durationMs },
        "Build failed",
      );
      if (
        error instanceof AppError &&
        (error.code === "PROJECT_NOT_FOUND" ||
          error.code === "INVALID_PROJECT_SLUG")
      ) {
        throw error;
      }
      return result;
    } finally {
      inMemoryBuilding.delete(projectSlug);
      release?.();
      buildLocks.delete(projectSlug);
    }
  }

  private async loadSnapshot(projectSlug: string): Promise<BuildSnapshot> {
    const project = await this.projects.readProject(projectSlug);
    const navigation = await this.projects.readNavigation(projectSlug);
    const paths = this.projects.getPaths(projectSlug);

    const readTree = async (nodes: Page[]): Promise<BuildSnapshotPage[]> => {
      const result: BuildSnapshotPage[] = [];
      for (const page of nodes) {
        const relative = join("content", page.file);
        const absolute = await this.projects.resolveProjectPath(
          projectSlug,
          relative,
        );
        await assertNotSymlink(absolute);
        if (!(await pathExists(absolute))) {
          throw new AppError(
            400,
            BUILD_DIAGNOSTIC_CODES.MISSING_DOCUMENT,
            `Missing Markdown file for page ${page.title}`,
            { pageId: page.id, sourceFile: page.file },
          );
        }
        const source = await readUtf8File(absolute);
        const entry: BuildSnapshotPage = {
          id: page.id,
          title: page.title,
          slug: page.slug,
          file: page.file,
          source,
        };
        if (page.children !== undefined && page.children.length > 0) {
          entry.children = await readTree(page.children);
        }
        result.push(entry);
      }
      return result;
    };

    const loadedPages = await readTree(navigation.items);
    const { assets, errors } = await listProjectImageAssets(paths.imagesRoot);
    if (errors.length > 0) {
      throw new AppError(
        400,
        errors[0]?.code ?? BUILD_DIAGNOSTIC_CODES.MISSING_ASSET,
        errors[0]?.message ?? "Asset snapshot failed",
      );
    }

    return {
      projectSlug: project.slug,
      projectTitle: project.title,
      pages: loadedPages,
      ...(project.appearance === undefined
        ? {}
        : { appearance: project.appearance }),
      assets,
    };
  }

  private async compileAllPages(options: {
    snapshot: BuildSnapshot;
    pages: Page[];
    routes: BuildRoute[];
    stagingRoot: string;
  }): Promise<{
    errors: BuildDiagnostic[];
    warnings: BuildDiagnostic[];
    searchPages: Array<{
      route: BuildRoute;
      breadcrumbTitles: string[];
      headings: Heading[];
    }>;
  }> {
    const { snapshot, pages, routes, stagingRoot } = options;
    const errors: BuildDiagnostic[] = [];
    const warnings: BuildDiagnostic[] = [];
    const searchPages: Array<{
      route: BuildRoute;
      breadcrumbTitles: string[];
      headings: Heading[];
    }> = [];
    const compiledById = new Map<
      string,
      { compiled: CompiledDocument; route: BuildRoute; source: string }
    >();

    const sourceById = new Map<string, string>();
    const collectSources = (nodes: BuildSnapshotPage[]): void => {
      for (const node of nodes) {
        sourceById.set(node.id, node.source);
        if (node.children !== undefined) {
          collectSources(node.children);
        }
      }
    };
    collectSources(snapshot.pages);

    const pageRefs = flattenPages(pages).map((entry) => ({
      id: entry.id,
      file: entry.file,
    }));

    const hrefForPage = (
      fromRoute: BuildRoute,
      pageId: string,
      fragment = "",
      query = "",
    ): string => {
      const target = findRouteByPageId(routes, pageId);
      if (target === undefined) {
        return "";
      }
      let absolute = target.url;
      if (query.length > 0) {
        absolute = `${absolute}?${query}`;
      }
      if (fragment.length > 0) {
        absolute = `${absolute}#${fragment}`;
      }
      return relativeUrl(fromRoute.slugPath, absolute);
    };

    const assetHref = (fromRoute: BuildRoute, fileName: string): string => {
      const absolute = `/assets/images/${encodeURIComponent(fileName)}`;
      return relativeUrl(fromRoute.slugPath, absolute);
    };

    const pageHrefFrom = (fromRoute: BuildRoute) => {
      return (pageId: string, fragment = ""): string =>
        hrefForPage(fromRoute, pageId, fragment);
    };

    // First pass: compile all pages to collect headings for anchor checks.
    await mapPool(routes, COMPILE_CONCURRENCY, async (route) => {
      const source = sourceById.get(route.pageId);
      if (source === undefined) {
        errors.push({
          severity: "error",
          code: BUILD_DIAGNOSTIC_CODES.MISSING_DOCUMENT,
          message: `Missing source for page ${route.title}`,
          pageId: route.pageId,
          pageTitle: route.title,
          sourceFile: route.sourceFile,
        });
        return;
      }

      try {
        const compiled = await compileMarkdown(source, {
          highlighting: true,
          context: {
            projectSlug: snapshot.projectSlug,
            pageId: route.pageId,
            fileName: route.sourceFile,
            pages: pageRefs,
            resolvePageUrl: ({ pageId, query, fragment }) =>
              hrefForPage(route, pageId, fragment, query),
            resolveAssetUrl: (fileName) => {
              const exists = snapshot.assets.some(
                (asset) => asset.fileName === fileName,
              );
              if (!exists) {
                return undefined;
              }
              return assetHref(route, fileName);
            },
          },
        });
        compiledById.set(route.pageId, { compiled, route, source });
      } catch (error) {
        if (error instanceof MarkdownCompileError) {
          errors.push({
            severity: "error",
            code: BUILD_DIAGNOSTIC_CODES.COMPILATION_FAILED,
            message: error.message,
            pageId: route.pageId,
            pageTitle: route.title,
            sourceFile: route.sourceFile,
          });
          return;
        }
        errors.push({
          severity: "error",
          code: BUILD_DIAGNOSTIC_CODES.COMPILATION_FAILED,
          message:
            error instanceof Error ? error.message : "Compilation failed",
          pageId: route.pageId,
          pageTitle: route.title,
          sourceFile: route.sourceFile,
        });
      }
    });

    if (errors.length > 0) {
      return { errors, warnings, searchPages };
    }

    const headingsByPageId = new Map<string, Set<string>>();
    for (const [pageId, entry] of compiledById) {
      headingsByPageId.set(
        pageId,
        new Set(entry.compiled.headings.map((heading) => heading.id)),
      );
    }

    // Second pass diagnostics + HTML render.
    for (const route of routes) {
      const entry = compiledById.get(route.pageId);
      if (entry === undefined) {
        continue;
      }
      const { compiled } = entry;
      const pageContext = {
        pageId: route.pageId,
        pageTitle: route.title,
        sourceFile: route.sourceFile,
      };

      for (const diagnostic of compiled.diagnostics) {
        const mapped = toBuildDiagnostic(diagnostic, pageContext);
        if (
          diagnostic.severity === "error" ||
          BLOCKING_MARKDOWN_CODES.has(diagnostic.code)
        ) {
          errors.push({ ...mapped, severity: "error" });
        } else {
          warnings.push(mapped);
        }
      }

      for (const link of compiled.links) {
        if (
          link.kind === "internal" &&
          link.targetPageId !== undefined &&
          link.fragment !== undefined &&
          link.fragment.length > 0
        ) {
          const anchors = headingsByPageId.get(link.targetPageId);
          if (anchors === undefined || !anchors.has(link.fragment)) {
            errors.push({
              severity: "error",
              code: BUILD_DIAGNOSTIC_CODES.MISSING_ANCHOR,
              message: `Missing heading anchor #${link.fragment}`,
              ...pageContext,
            });
          }
        }
        if (
          link.kind === "anchor" &&
          link.fragment !== undefined &&
          link.fragment.length > 0
        ) {
          const anchors = headingsByPageId.get(route.pageId);
          if (anchors === undefined || !anchors.has(link.fragment)) {
            errors.push({
              severity: "error",
              code: BUILD_DIAGNOSTIC_CODES.MISSING_ANCHOR,
              message: `Missing heading anchor #${link.fragment}`,
              ...pageContext,
            });
          }
        }
      }
    }

    if (errors.length > 0) {
      return { errors, warnings, searchPages };
    }

    const ordered = walkPagesPreorder(pages);

    for (const route of routes) {
      const entry = compiledById.get(route.pageId);
      if (entry === undefined) {
        continue;
      }
      const match = ordered.find((item) => item.page.id === route.pageId);
      if (match === undefined) {
        continue;
      }

      const hrefBuilder = pageHrefFrom(route);
      const navigation = buildViewerNavigation(
        snapshot.projectSlug,
        pages,
        pages,
        hrefBuilder,
      );
      const breadcrumbs = buildBreadcrumbs(
        snapshot.projectSlug,
        pages,
        match.page,
        match.ancestors,
        hrefBuilder,
      );
      const { previous, next } = buildPreviousNext(
        snapshot.projectSlug,
        pages,
        route.pageId,
        hrefBuilder,
      );

      const html = enhanceViewerHtml(entry.compiled.html);
      const appearance = snapshot.appearance;
      const assetHref = (name: string | undefined) => {
        const path = `assets/images/${name ?? ""}`;
        return name &&
          snapshot.assets.some((asset) => asset.relativePath === path)
          ? relativeUrl(route.slugPath, `/${path}`)
          : undefined;
      };
      const logoHref = assetHref(appearance?.logo);
      const faviconHref =
        assetHref(appearance?.favicon) ??
        relativeUrl(route.slugPath, "/static/favicon.ico");
      const body = await renderStaticPage({
        project: {
          title: snapshot.appearance?.title ?? snapshot.projectTitle,
          slug: snapshot.projectSlug,
          ...(appearance && { appearance }),
          ...(logoHref && { logoHref }),
          faviconHref,
        },
        navigation,
        page: {
          id: route.pageId,
          title: route.title,
          href: relativeUrl(route.slugPath, route.url),
        },
        articleHtml: html,
        headings: entry.compiled.headings,
        breadcrumbs,
        previous,
        next,
        pageDepth: route.depth,
      });

      const document = wrapStaticHtml({
        title: `${route.title} | ${snapshot.appearance?.title ?? `${snapshot.projectTitle} Documentation`}`,
        description: snapshot.appearance?.description,
        faviconHref,
        canonical: snapshot.appearance?.baseUrl
          ? new URL(
              route.url.replace(/^\//u, ""),
              snapshot.appearance.baseUrl.replace(/\/?$/u, "/"),
            ).href
          : undefined,
        bodyHtml: body,
        cssHref: relativeUrl(route.slugPath, "/static/viewer.css"),
        jsHref: relativeUrl(route.slugPath, "/static/viewer.js"),
      });

      const outputPath = join(stagingRoot, ...route.outputFile.split("/"));
      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, document, "utf8");

      searchPages.push({
        route,
        breadcrumbTitles: [...match.ancestors, match.page].map(
          (item) => item.title,
        ),
        headings: entry.compiled.headings,
      });
    }

    return { errors, warnings, searchPages };
  }

  private async copyViewerRuntime(stagingRoot: string): Promise<void> {
    const staticDir = join(stagingRoot, "static");
    await mkdir(staticDir, { recursive: true });

    const candidates = [
      join(fileURLToPath(new URL(".", import.meta.url)), "../../viewer-static"),
      join(process.cwd(), "dist/viewer-static"),
      join(process.cwd(), "src/web/viewer"),
    ];

    let cssSource: string | undefined;
    let jsSource: string | undefined;

    for (const root of candidates) {
      const css = join(root, "viewer.css");
      const js = join(root, "viewer.js");
      if ((await pathExists(css)) && cssSource === undefined) {
        cssSource = css;
      }
      if ((await pathExists(js)) && jsSource === undefined) {
        jsSource = js;
      }
    }

    // Development fallback: copy CSS from source and a tiny runtime stub built later.
    if (cssSource === undefined) {
      cssSource = join(process.cwd(), "src/web/viewer/viewer.css");
    }
    if (!(await pathExists(cssSource))) {
      throw new AppError(
        500,
        BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        "Viewer CSS for static builds is missing. Run the viewer-static build.",
      );
    }

    const { copyFile } = await import("node:fs/promises");
    await copyFile(cssSource, join(staticDir, "viewer.css"));

    if (jsSource !== undefined && (await pathExists(jsSource))) {
      await copyFile(jsSource, join(staticDir, "viewer.js"));
      await copyFile(
        join(dirname(jsSource), "favicon.ico"),
        join(staticDir, "favicon.ico"),
      );
      await copyFile(
        join(dirname(jsSource), "mermaid.min.js"),
        join(staticDir, "mermaid.min.js"),
      );
    } else {
      // Development: import TypeScript runtime via a prebuilt path or generate placeholder.
      throw new AppError(
        500,
        BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        "Viewer JS runtime for static builds is missing. Run the viewer-static build.",
      );
    }
  }

  private async persistFailedAttempt(
    projectSlug: string,
    result: BuildResult,
    startedAt: string,
  ): Promise<void> {
    const existing =
      inMemoryMetadata.get(projectSlug) ??
      (await readBuildMetadata(this.dataRoot, projectSlug)) ??
      emptyMetadata(projectSlug, result.projectTitle);
    const metadata = applyFailedAttempt(existing, result, startedAt);
    inMemoryMetadata.set(projectSlug, metadata);
    await writeBuildMetadata(this.dataRoot, metadata);
  }

  private async persistSuccessfulAttempt(
    projectSlug: string,
    result: BuildResult,
    sourceHash: string,
    sizeBytes: number,
  ): Promise<void> {
    const existing =
      inMemoryMetadata.get(projectSlug) ??
      (await readBuildMetadata(this.dataRoot, projectSlug)) ??
      emptyMetadata(projectSlug, result.projectTitle);
    const metadata = applySuccessfulAttempt(
      existing,
      result,
      sourceHash,
      sizeBytes,
    );
    inMemoryMetadata.set(projectSlug, metadata);
    await writeBuildMetadata(this.dataRoot, metadata);
  }
}

function snapshotPagesToNavigation(pages: BuildSnapshotPage[]): Page[] {
  return pages.map((page) => {
    const item: Page = {
      id: page.id,
      title: page.title,
      slug: page.slug,
      file: page.file,
    };
    if (page.children !== undefined && page.children.length > 0) {
      item.children = snapshotPagesToNavigation(page.children);
    }
    return item;
  });
}

function failedResult(options: {
  projectSlug: string;
  projectTitle: string;
  durationMs: number;
  errors: BuildDiagnostic[];
  warnings?: BuildDiagnostic[];
  pageCount?: number;
  assetCount?: number;
  hasPreviousBuild: boolean;
}): BuildResult {
  return {
    projectSlug: options.projectSlug,
    projectTitle: options.projectTitle,
    status: "failed",
    pageCount: options.pageCount ?? 0,
    assetCount: options.assetCount ?? 0,
    durationMs: options.durationMs,
    outputDirectory: displayOutputDirectory(options.projectSlug),
    warnings: options.warnings ?? [],
    errors: options.errors,
    hasPreviousBuild: options.hasPreviousBuild,
    finishedAt: new Date().toISOString(),
  };
}

function toCaughtDiagnostic(error: unknown): BuildDiagnostic {
  if (error instanceof AppError) {
    return {
      severity: "error",
      code: error.code,
      message: error.message,
      ...(typeof error.details?.["pageId"] === "string"
        ? { pageId: error.details["pageId"] }
        : {}),
      ...(typeof error.details?.["sourceFile"] === "string"
        ? { sourceFile: error.details["sourceFile"] }
        : {}),
    };
  }
  return {
    severity: "error",
    code: BUILD_DIAGNOSTIC_CODES.BUILD_WRITE_FAILED,
    message: error instanceof Error ? error.message : "Build failed",
  };
}

async function mapPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const runners = Array.from(
    { length: Math.min(concurrency, Math.max(items.length, 1)) },
    async () => {
      while (index < items.length) {
        const current = index;
        index += 1;
        const item = items[current];
        if (item !== undefined) {
          await worker(item);
        }
      }
    },
  );
  await Promise.all(runners);
}
