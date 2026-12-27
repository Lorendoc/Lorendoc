import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

import { assertNotSymlink, pathExists } from "../storage/fs.js";
import {
  BUILD_DIAGNOSTIC_CODES,
  type BuildDiagnostic,
  type BuildSnapshotAsset,
} from "./types.js";

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".ico",
]);

export async function listProjectImageAssets(
  imagesRoot: string,
): Promise<{ assets: BuildSnapshotAsset[]; errors: BuildDiagnostic[] }> {
  const assets: BuildSnapshotAsset[] = [];
  const errors: BuildDiagnostic[] = [];

  if (!(await pathExists(imagesRoot))) {
    return { assets, errors };
  }

  let entries;
  try {
    entries = await readdir(imagesRoot, { withFileTypes: true });
  } catch (error) {
    errors.push({
      severity: "error",
      code: BUILD_DIAGNOSTIC_CODES.BUILD_WRITE_FAILED,
      message: `Failed to read assets directory: ${errorMessage(error)}`,
    });
    return { assets, errors };
  }

  for (const entry of entries) {
    const absolutePath = join(imagesRoot, entry.name);
    try {
      await assertNotSymlink(absolutePath);
    } catch {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.MISSING_ASSET,
        message: `Symbolic link is not allowed for asset ${entry.name}`,
        sourceFile: `assets/images/${entry.name}`,
      });
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    const extension = extensionOf(entry.name);
    if (!IMAGE_EXTENSIONS.has(extension)) {
      continue;
    }

    assets.push({
      fileName: entry.name,
      relativePath: `assets/images/${entry.name}`,
      absolutePath,
    });
  }

  return { assets, errors };
}

export async function copyAssetsToStaging(
  stagingRoot: string,
  assets: BuildSnapshotAsset[],
): Promise<BuildDiagnostic[]> {
  const errors: BuildDiagnostic[] = [];
  const imagesDir = join(stagingRoot, "assets", "images");
  await mkdir(imagesDir, { recursive: true });

  for (const asset of assets) {
    try {
      await assertNotSymlink(asset.absolutePath);
      const target = join(stagingRoot, "assets", "images", asset.fileName);
      await copyFile(asset.absolutePath, target);
    } catch (error) {
      errors.push({
        severity: "error",
        code: BUILD_DIAGNOSTIC_CODES.BUILD_WRITE_FAILED,
        message: `Failed to copy asset ${asset.fileName}: ${errorMessage(error)}`,
        sourceFile: asset.relativePath,
      });
    }
  }

  return errors;
}

function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  if (index < 0) {
    return "";
  }
  return fileName.slice(index).toLowerCase();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}
