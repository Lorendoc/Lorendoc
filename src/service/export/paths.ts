import { relative, resolve } from "node:path";
import { realpath } from "node:fs/promises";

import { AppError, pathExists } from "../storage/fs.js";

function isSameOrNested(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !rel.includes("..\\"));
}

export function assertSafeExportRoot(options: {
  dataRoot: string;
  exportRoot: string;
}): string {
  const dataRoot = resolve(options.dataRoot);
  const exportRoot = resolve(options.exportRoot);

  const forbidden = [
    joinResolved(dataRoot, "projects"),
    joinResolved(dataRoot, "builds"),
    joinResolved(dataRoot, "build-reports"),
    joinResolved(dataRoot, "temp"),
  ];

  for (const forbiddenRoot of forbidden) {
    if (
      isSameOrNested(forbiddenRoot, exportRoot) ||
      isSameOrNested(exportRoot, forbiddenRoot)
    ) {
      throw new AppError(
        400,
        "INVALID_EXPORT_DESTINATION",
        "Export directory overlaps a protected application directory",
      );
    }
  }

  return exportRoot;
}

function joinResolved(root: string, segment: string): string {
  return resolve(root, segment);
}

export function displayExportDirectory(
  dataRoot: string,
  exportRoot: string,
  projectSlug: string,
): string {
  const resolvedData = resolve(dataRoot);
  const resolvedExport = resolve(exportRoot);
  const rel = relative(resolvedData, resolvedExport);
  if (!rel.startsWith("..") && !rel.includes("..\\")) {
    const base =
      rel.length === 0 ? "data" : `data/${rel.split("\\").join("/")}`;
    return `${base}/${projectSlug}/`.replaceAll("//", "/");
  }
  return `exports/${projectSlug}/`;
}

export async function resolveExportDestination(options: {
  dataRoot: string;
  exportRoot: string;
  projectSlug: string;
}): Promise<{ absolutePath: string; displayPath: string }> {
  const exportRoot = assertSafeExportRoot({
    dataRoot: options.dataRoot,
    exportRoot: options.exportRoot,
  });
  const absolutePath = resolve(exportRoot, options.projectSlug);
  const relativeToExport = relative(exportRoot, absolutePath);
  if (
    relativeToExport === "" ||
    relativeToExport.startsWith("..") ||
    relativeToExport.includes("/") ||
    relativeToExport.includes("\\")
  ) {
    throw new AppError(
      400,
      "INVALID_EXPORT_DESTINATION",
      "Export path escapes the configured export directory",
    );
  }

  if (await pathExists(absolutePath)) {
    const real = await realpath(absolutePath);
    const realExport = await realpath(exportRoot).catch(() => exportRoot);
    if (!isSameOrNested(realExport, real)) {
      throw new AppError(
        400,
        "INVALID_EXPORT_DESTINATION",
        "Export destination escapes the configured export directory",
      );
    }
  }

  return {
    absolutePath,
    displayPath: displayExportDirectory(
      options.dataRoot,
      exportRoot,
      options.projectSlug,
    ),
  };
}
