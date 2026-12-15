import { randomUUID } from "node:crypto";
import { join } from "node:path";

import {
  ensureDirectory,
  pathExists,
  removeDirectoryIfExists,
  renamePath,
} from "../storage/fs.js";
import { BUILD_DIAGNOSTIC_CODES, type BuildDiagnostic } from "./types.js";

interface BuildAccessState {
  readers: number;
  replacing: boolean;
  waiters: Array<() => void>;
}

const buildAccess = new Map<string, BuildAccessState>();

function getAccess(projectSlug: string): BuildAccessState {
  let state = buildAccess.get(projectSlug);
  if (state === undefined) {
    state = { readers: 0, replacing: false, waiters: [] };
    buildAccess.set(projectSlug, state);
  }
  return state;
}

function notifyWaiters(state: BuildAccessState): void {
  const waiters = state.waiters.splice(0);
  for (const resolve of waiters) {
    resolve();
  }
}

/** Acquire a shared read lock on the published build directory. */
export async function acquireBuildReadLock(
  projectSlug: string,
): Promise<() => void> {
  for (;;) {
    const state = getAccess(projectSlug);
    if (!state.replacing) {
      state.readers += 1;
      return () => {
        state.readers = Math.max(0, state.readers - 1);
        if (state.readers === 0) {
          notifyWaiters(state);
        }
      };
    }
    await new Promise<void>((resolve) => {
      state.waiters.push(resolve);
    });
  }
}

async function waitForNoReaders(projectSlug: string): Promise<void> {
  for (;;) {
    const state = getAccess(projectSlug);
    if (state.readers === 0) {
      return;
    }
    await new Promise<void>((resolve) => {
      state.waiters.push(resolve);
    });
  }
}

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
 * Waits for active readers, then uses two-step rename with rollback.
 */
export async function replaceBuildDirectory(options: {
  dataRoot: string;
  projectSlug: string;
  stagingRoot: string;
}): Promise<{ errors: BuildDiagnostic[]; previousPreserved: boolean }> {
  const state = getAccess(options.projectSlug);
  state.replacing = true;
  await waitForNoReaders(options.projectSlug);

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
  } finally {
    state.replacing = false;
    notifyWaiters(state);
  }
}

export async function cleanupStaging(stagingRoot: string): Promise<void> {
  await removeDirectoryIfExists(stagingRoot);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}
