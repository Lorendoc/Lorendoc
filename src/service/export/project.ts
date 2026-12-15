import { randomUUID } from "node:crypto";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";

import type { FastifyBaseLogger } from "fastify";

import type { ProjectStore } from "../projects/store.js";
import {
  AppError,
  ensureDirectory,
  pathExists,
  removeDirectoryIfExists,
  withProjectLock,
} from "../storage/fs.js";
import { createZipStreamFromRoot } from "./archive.js";

export class ProjectExportService {
  constructor(
    private readonly projects: ProjectStore,
    private readonly dataRoot: string,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async streamProjectZip(projectSlug: string): Promise<{
    stream: Readable;
    fileName: string;
    cleanup: () => Promise<void>;
    fileCount: number;
  }> {
    const project = await this.projects.readProject(projectSlug);
    const staging = join(
      this.dataRoot,
      "temp",
      `project-export-${projectSlug}-${randomUUID()}`,
    );

    await ensureDirectory(join(this.dataRoot, "temp"));

    try {
      await withProjectLock(projectSlug, async () => {
        const paths = this.projects.getPaths(projectSlug);
        await mkdir(staging, { recursive: true });
        await mkdir(join(staging, "content"), { recursive: true });
        await mkdir(join(staging, "assets", "images"), { recursive: true });

        await writeFile(
          join(staging, "lorendoc.json"),
          `${JSON.stringify(project, null, 2)}\n`,
          "utf8",
        );

        const navigation = await this.projects.readNavigation(projectSlug);
        await writeFile(
          join(staging, "navigation.json"),
          `${JSON.stringify(navigation, null, 2)}\n`,
          "utf8",
        );

        if (await pathExists(paths.contentRoot)) {
          await cp(paths.contentRoot, join(staging, "content"), {
            recursive: true,
            verbatimSymlinks: false,
          });
        }

        if (await pathExists(paths.imagesRoot)) {
          await cp(paths.imagesRoot, join(staging, "assets", "images"), {
            recursive: true,
            verbatimSymlinks: false,
          });
        }
      });

      const { stream, fileCount } = await createZipStreamFromRoot(staging);
      const cleanup = async (): Promise<void> => {
        await removeDirectoryIfExists(staging);
      };

      stream.on("error", () => {
        void cleanup();
      });
      stream.on("end", () => {
        void cleanup();
      });
      stream.on("close", () => {
        void cleanup();
      });

      this.logger.info(
        { projectSlug, format: "project-zip", fileCount },
        "Project export completed",
      );

      return {
        stream,
        fileName: `${projectSlug}-project.zip`,
        cleanup,
        fileCount,
      };
    } catch (error) {
      await removeDirectoryIfExists(staging).catch(() => undefined);
      this.logger.error(
        {
          err: error,
          projectSlug,
          format: "project-zip",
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
        error instanceof Error ? error.message : "Project export failed",
      );
    }
  }
}
