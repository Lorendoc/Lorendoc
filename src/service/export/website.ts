import { randomUUID } from "node:crypto";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";

import type { FastifyBaseLogger } from "fastify";

import { acquireBuildReadLock, buildOutputPath } from "../builder/replace.js";
import { buildDirectoryAvailable } from "../builder/report.js";
import type { ProjectStore } from "../projects/store.js";
import {
  AppError,
  assertNotSymlink,
  ensureDirectory,
  pathExists,
  removeDirectoryIfExists,
  renamePath,
} from "../storage/fs.js";
import { createZipStreamFromRoot } from "./archive.js";
import { resolveExportDestination } from "./paths.js";

const folderExportLocks = new Set<string>();

export class WebsiteExportService {
  constructor(
    private readonly projects: ProjectStore,
    private readonly dataRoot: string,
    private readonly exportRoot: string,
    private readonly logger: FastifyBaseLogger,
  ) {}

  isExportRunning(projectSlug: string): boolean {
    return folderExportLocks.has(projectSlug);
  }

  async streamWebsiteZip(projectSlug: string): Promise<{
    stream: Readable;
    fileName: string;
    release: () => void;
    fileCount: number;
  }> {
    await this.projects.readProject(projectSlug);
    const unlock = await acquireBuildReadLock(projectSlug);
    let released = false;
    const release = (): void => {
      if (released) {
        return;
      }
      released = true;
      unlock();
    };
    const buildRoot = buildOutputPath(this.dataRoot, projectSlug);
    const started = Date.now();
    this.logger.info(
      { projectSlug, format: "website-zip" },
      "Website export started",
    );

    try {
      if (!(await buildDirectoryAvailable(this.dataRoot, projectSlug))) {
        throw new AppError(
          404,
          "BUILD_NOT_FOUND",
          "No successful build is available for this project",
        );
      }
      const { stream, fileCount } = await createZipStreamFromRoot(buildRoot);
      stream.on("error", (error) => {
        this.logger.error(
          { err: error, projectSlug, format: "website-zip" },
          "Website export failed",
        );
        release();
      });
      stream.on("end", () => {
        this.logger.info(
          {
            projectSlug,
            format: "website-zip",
            fileCount,
            durationMs: Date.now() - started,
          },
          "Website export completed",
        );
        release();
      });
      stream.on("close", () => {
        release();
      });

      return {
        stream,
        fileName: `${projectSlug}-website.zip`,
        release,
        fileCount,
      };
    } catch (error) {
      release();
      this.logger.error(
        {
          err: error,
          projectSlug,
          format: "website-zip",
          errorCode: error instanceof AppError ? error.code : "EXPORT_FAILED",
        },
        "Website export failed",
      );
      throw error;
    }
  }

  async exportWebsiteFolder(
    projectSlug: string,
    replace: boolean,
  ): Promise<{ destination: string; replaced: boolean }> {
    await this.projects.readProject(projectSlug);
    if (!(await buildDirectoryAvailable(this.dataRoot, projectSlug))) {
      throw new AppError(
        404,
        "BUILD_NOT_FOUND",
        "No successful build is available for this project",
      );
    }

    if (folderExportLocks.has(projectSlug)) {
      throw new AppError(
        409,
        "OPERATION_IN_PROGRESS",
        "A folder export is already running for this project",
      );
    }

    folderExportLocks.add(projectSlug);
    const started = Date.now();
    this.logger.info(
      { projectSlug, format: "website-folder" },
      "Website export started",
    );

    const releaseRead = await acquireBuildReadLock(projectSlug);
    try {
      const destination = await resolveExportDestination({
        dataRoot: this.dataRoot,
        exportRoot: this.exportRoot,
        projectSlug,
      });

      const exists = await pathExists(destination.absolutePath);
      if (exists) {
        await assertNotSymlink(destination.absolutePath);
        if (!replace) {
          throw new AppError(
            409,
            "EXPORT_DESTINATION_EXISTS",
            "Export destination already exists. Confirm replacement to continue.",
            { destination: destination.displayPath },
          );
        }
      }

      await ensureDirectory(this.exportRoot);
      await ensureDirectory(join(this.dataRoot, "temp"));

      const staging = join(
        this.dataRoot,
        "temp",
        `export-${projectSlug}-${randomUUID()}`,
      );
      const backup = join(
        this.dataRoot,
        "temp",
        `export-backup-${projectSlug}-${randomUUID()}`,
      );

      try {
        const buildRoot = buildOutputPath(this.dataRoot, projectSlug);
        await cp(buildRoot, staging, {
          recursive: true,
          verbatimSymlinks: false,
        });

        if (exists) {
          await renamePath(destination.absolutePath, backup);
        }

        try {
          await renamePath(staging, destination.absolutePath);
        } catch (error) {
          if (exists) {
            await renamePath(backup, destination.absolutePath).catch(
              () => undefined,
            );
          }
          throw new AppError(
            500,
            "EXPORT_FAILED",
            `Failed to publish export directory: ${errorMessage(error)}`,
          );
        }

        if (exists) {
          await removeDirectoryIfExists(backup);
        }

        this.logger.info(
          {
            projectSlug,
            format: "website-folder",
            durationMs: Date.now() - started,
            destination: destination.displayPath,
          },
          "Website export completed",
        );

        return {
          destination: destination.displayPath,
          replaced: exists,
        };
      } catch (error) {
        await removeDirectoryIfExists(staging).catch(() => undefined);
        throw error;
      }
    } catch (error) {
      this.logger.error(
        {
          err: error,
          projectSlug,
          format: "website-folder",
          errorCode: error instanceof AppError ? error.code : "EXPORT_FAILED",
        },
        "Website export failed",
      );
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(
        500,
        "EXPORT_FAILED",
        error instanceof Error ? error.message : "Website folder export failed",
      );
    } finally {
      releaseRead();
      folderExportLocks.delete(projectSlug);
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}
