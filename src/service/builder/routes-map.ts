import type { Page } from "../navigation/types.js";
import { walkPagesPreorder } from "../viewer/tree.js";
import {
  BUILD_DIAGNOSTIC_CODES,
  type BuildDiagnostic,
  type BuildRoute,
} from "./types.js";
import { buildCleanUrl, buildOutputFile } from "./urls.js";

const RESERVED_ROUTE_SEGMENTS = new Set([
  "assets",
  "static",
  "con",
  "prn",
  "aux",
  "nul",
  "com1",
  "com2",
  "com3",
  "com4",
  "com5",
  "com6",
  "com7",
  "com8",
  "com9",
  "lpt1",
  "lpt2",
  "lpt3",
  "lpt4",
  "lpt5",
  "lpt6",
  "lpt7",
  "lpt8",
  "lpt9",
]);

export interface RouteMapResult {
  routes: BuildRoute[];
  errors: BuildDiagnostic[];
}

export function generateRouteMap(pages: Page[]): RouteMapResult {
  const ordered = walkPagesPreorder(pages);
  const routes: BuildRoute[] = [];
  const errors: BuildDiagnostic[] = [];
  const urlOwners = new Map<string, BuildRoute>();
  const outputOwners = new Map<string, BuildRoute>();

  for (const entry of ordered) {
    const slugPath = entry.slugPath;
    const invalidSegment = slugPath.find((segment) =>
      isInvalidRouteSegment(segment),
    );
    if (invalidSegment !== undefined) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.INVALID_ROUTE,
        message: `Page slug "${invalidSegment}" is reserved or invalid for Clean URLs`,
        pageId: entry.page.id,
        pageTitle: entry.page.title,
        sourceFile: entry.page.file,
      });
      continue;
    }

    const route: BuildRoute = {
      pageId: entry.page.id,
      title: entry.page.title,
      sourceFile: entry.page.file,
      slugPath,
      url: buildCleanUrl(slugPath),
      outputFile: buildOutputFile(slugPath),
      depth: slugPath.length,
    };

    const existingUrl = urlOwners.get(route.url);
    if (existingUrl !== undefined) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.ROUTE_COLLISION,
        message: `Route collision for ${route.url}: pages "${existingUrl.title}" and "${route.title}"`,
        pageId: route.pageId,
        pageTitle: route.title,
        sourceFile: route.sourceFile,
      });
      continue;
    }

    const existingOutput = outputOwners.get(route.outputFile);
    if (existingOutput !== undefined) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.ROUTE_COLLISION,
        message: `Output path collision for ${route.outputFile}: pages "${existingOutput.title}" and "${route.title}"`,
        pageId: route.pageId,
        pageTitle: route.title,
        sourceFile: route.sourceFile,
      });
      continue;
    }

    // Top-level reserved directories collide with site folders.
    const top = slugPath[0];
    if (top !== undefined && RESERVED_ROUTE_SEGMENTS.has(top.toLowerCase())) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.INVALID_ROUTE,
        message: `Top-level slug "${top}" conflicts with a reserved build directory`,
        pageId: route.pageId,
        pageTitle: route.title,
        sourceFile: route.sourceFile,
      });
      continue;
    }

    urlOwners.set(route.url, route);
    outputOwners.set(route.outputFile, route);
    routes.push(route);
  }

  return { routes, errors };
}

export function findRouteByPageId(
  routes: BuildRoute[],
  pageId: string,
): BuildRoute | undefined {
  return routes.find((route) => route.pageId === pageId);
}

function isInvalidRouteSegment(segment: string): boolean {
  if (segment.trim().length === 0) {
    return true;
  }
  if (
    segment.includes("/") ||
    segment.includes("\\") ||
    segment.includes("\0")
  ) {
    return true;
  }
  if (segment === "." || segment === "..") {
    return true;
  }
  if (RESERVED_ROUTE_SEGMENTS.has(segment.toLowerCase())) {
    return true;
  }
  // Windows device names with extension still reserved.
  const base = segment.split(".")[0]?.toLowerCase() ?? segment.toLowerCase();
  return RESERVED_ROUTE_SEGMENTS.has(base);
}
