import { randomUUID } from "node:crypto";
import { join } from "node:path";

import {
  ensureDirectory,
  pathExists,
  removeDirectoryIfExists,
  renamePath,
} from "../storage/fs.js";
import { BUILD_DIAGNOSTIC_CODES, type BuildDiagnostic } from "./types.js";

export function buildStagingPath(
  dataRoot: string,
  projectSlug: string,
): string {
  return join(dataRoot, "temp", `build-${projectSlug}-${randomUUID()}`);
}

export function buildOutputPath(dataRoot: string, projectSlug: string): string {
  return join(dataRoot, "builds", projectSlug);
}

export function buildReportPath(dataRoot: string, projectSlug: string): string {
  return join(dataRoot, "build-reports", `${projectSlug}.json`);
}

export function buildBackupPath(dataRoot: string, projectSlug: string): string {
  return join(dataRoot, "temp", `build-backup-${projectSlug}-${randomUUID()}`);
}

/**
 * Replace the previous successful build with the staging directory.
 * Uses two-step rename with rollback. Not claimed as fully atomic on all FS.
 */
export async function replaceBuildDirectory(options: {
  dataRoot: string;
  projectSlug: string;
  stagingRoot: string;
}): Promise<{ errors: BuildDiagnostic[]; previousPreserved: boolean }> {
  const outputRoot = buildOutputPath(options.dataRoot, options.projectSlug);
  const backupRoot = buildBackupPath(options.dataRoot, options.projectSlug);
  const hadPrevious = await pathExists(outputRoot);
  let previousPreserved = hadPrevious;

  try {
    await ensureDirectory(join(options.dataRoot, "builds"));
    await ensureDirectory(join(options.dataRoot, "temp"));

    if (hadPrevious) {
      await renamePath(outputRoot, backupRoot);
    }

    try {
      await renamePath(options.stagingRoot, outputRoot);
    } catch (error) {
      if (hadPrevious) {
        await renamePath(backupRoot, outputRoot).catch(() => undefined);
        previousPreserved = true;
      }
      return {
        previousPreserved,
        errors: [
          {
            severity: "error",
            code: BUILD_DIAGNOSTIC_CODES.BUILD_WRITE_FAILED,
            message: `Failed to publish build directory: ${errorMessage(error)}`,
          },
        ],
      };
    }

    if (hadPrevious) {
      await removeDirectoryIfExists(backupRoot);
    }
    previousPreserved = false;
    return { errors: [], previousPreserved: hadPrevious };
  } catch (error) {
    return {
      previousPreserved: hadPrevious,
      errors: [
        {
          severity: "error",
          code: BUILD_DIAGNOSTIC_CODES.BUILD_WRITE_FAILED,
          message: `Failed to replace build directory: ${errorMessage(error)}`,
        },
      ],
    };
  }
}

export async function cleanupStaging(stagingRoot: string): Promise<void> {
  await removeDirectoryIfExists(stagingRoot);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}
