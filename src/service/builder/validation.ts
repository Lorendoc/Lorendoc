import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { parse, type DefaultTreeAdapterMap } from "parse5";

import { pathExists } from "../storage/fs.js";
import type { BuildRoute } from "./types.js";
import { BUILD_DIAGNOSTIC_CODES, type BuildDiagnostic } from "./types.js";

// Inspect generated markup, never the text of code samples or search labels.
export function inspectDependencies(html: string) {
  let server = false;
  let react = false;
  const pending: DefaultTreeAdapterMap["node"][] = [parse(html)];
  while (pending.length) {
    const node = pending.pop();
    if (!node) break;
    if ("childNodes" in node)
      for (const child of node.childNodes) pending.push(child);
    if (!("attrs" in node)) continue;
    for (const { name, value } of node.attrs) {
      if (name === "data-reactroot") react = true;
      if (name !== "href" && name !== "src" && name !== "action") continue;
      const url = value.trim();
      if (/^\/(?:api\/v1|view)(?:[/?#]|$)/u.test(url)) server = true;
      if (
        (node.tagName === "script" ||
          (node.tagName === "link" &&
            node.attrs.some(
              (attribute) =>
                attribute.name === "rel" &&
                /^(?:stylesheet|modulepreload)$/u.test(attribute.value),
            ))) &&
        /(?:^|\/)react(?:-dom)?[.\-/]/iu.test(url)
      )
        react = true;
    }
  }
  return { server, react };
}

export async function validateGeneratedWebsite(options: {
  stagingRoot: string;
  routes: BuildRoute[];
  assetRelativePaths: string[];
}): Promise<BuildDiagnostic[]> {
  const errors: BuildDiagnostic[] = [];
  const { stagingRoot, routes, assetRelativePaths } = options;

  const rootIndex = join(stagingRoot, "index.html");
  if (!(await pathExists(rootIndex))) {
    errors.push({
      severity: "error",
      code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
      message: "Root index.html is missing",
    });
  }

  for (const route of routes) {
    const pagePath = join(stagingRoot, ...route.outputFile.split("/"));
    if (!(await pathExists(pagePath))) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        message: `Missing HTML for page ${route.title}: ${route.outputFile}`,
        pageId: route.pageId,
        pageTitle: route.title,
        sourceFile: route.sourceFile,
      });
      continue;
    }

    const html = await readFile(pagePath, "utf8");
    if (
      !html.includes("<!DOCTYPE html>") &&
      !html.includes("<!doctype html>")
    ) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        message: `Generated HTML is incomplete for ${route.outputFile}`,
        pageId: route.pageId,
        pageTitle: route.title,
        sourceFile: route.sourceFile,
      });
    }

    const dependencies = inspectDependencies(html);
    if (dependencies.server) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        message: `Generated HTML references Lorendoc server routes: ${route.outputFile}`,
        pageId: route.pageId,
        pageTitle: route.title,
        sourceFile: route.sourceFile,
      });
    }

    if (dependencies.react) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        message: `Generated HTML appears to depend on React runtime: ${route.outputFile}`,
        pageId: route.pageId,
        pageTitle: route.title,
        sourceFile: route.sourceFile,
      });
    }
  }

  for (const required of [
    "static/viewer.css",
    "static/favicon.ico",
    "static/viewer.js",
    "static/mermaid.min.js",
    "static/search.json",
  ]) {
    if (!(await pathExists(join(stagingRoot, ...required.split("/"))))) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        message: `Missing required build file ${required}`,
      });
    }
  }

  const searchPath = join(stagingRoot, "static", "search.json");
  if (await pathExists(searchPath)) {
    try {
      const parsed = JSON.parse(await readFile(searchPath, "utf8")) as {
        entries?: unknown;
      };
      if (!Array.isArray(parsed.entries)) {
        errors.push({
          severity: "error",
          code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
          message: "search.json does not contain an entries array",
        });
      }
    } catch (error) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        message: `search.json is invalid JSON: ${error instanceof Error ? error.message : "unknown"}`,
      });
    }
  }

  for (const relative of assetRelativePaths) {
    if (!(await pathExists(join(stagingRoot, ...relative.split("/"))))) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.MISSING_ASSET,
        message: `Copied asset is missing from staging: ${relative}`,
        sourceFile: relative,
      });
    }
  }

  // Ensure no admin/source files leaked into the build.
  for (const forbidden of ["lorendoc.json", "navigation.json", "content"]) {
    if (await pathExists(join(stagingRoot, forbidden))) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.OUTPUT_VALIDATION_FAILED,
        message: `Build output must not contain ${forbidden}`,
      });
    }
  }

  return errors;
}

export async function directoryFileCount(root: string): Promise<number> {
  if (!(await pathExists(root))) {
    return 0;
  }

  let count = 0;
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const absolute = join(root, entry.name);
    if (entry.isDirectory()) {
      count += await directoryFileCount(absolute);
    } else if (entry.isFile()) {
      const fileStat = await stat(absolute);
      if (fileStat.isFile()) {
        count += 1;
      }
    }
  }
  return count;
}
