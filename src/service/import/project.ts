import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { FastifyBaseLogger } from "fastify";

import type { ProjectStore } from "../projects/store.js";
import type { ProjectRecord } from "../projects/types.js";
import { isValidProjectSlug } from "../storage/ids.js";
import {
  AppError,
  createDirectoryExclusive,
  ensureDirectory,
  nowIso,
  pathExists,
  removeDirectoryIfExists,
  removeFileIfExists,
  withProjectLock,
} from "../storage/fs.js";
import { validateExtractedProject } from "./validation.js";
import {
  extractZipSafely,
  saveUploadToTemp,
  type ImportLimits,
} from "./zip.js";

interface PendingImport {
  id: string;
  createdAt: number;
  stagingRoot: string;
  zipPath: string;
  archiveName: string;
  project: ProjectRecord;
  pageCount: number;
  assetCount: number;
}

export interface ImportValidateResult {
  importId: string;
  archiveName: string;
  projectName: string;
  suggestedSlug: string;
  pageCount: number;
  assetCount: number;
  valid: true;
}

export class ProjectImportService {
  private readonly pending = new Map<string, PendingImport>();

  constructor(
    private readonly projects: ProjectStore,
    private readonly dataRoot: string,
    private readonly limits: ImportLimits,
    private readonly importTtlMs: number,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async cleanupStaleTemps(): Promise<void> {
    const tempRoot = join(this.dataRoot, "temp");
    if (!(await pathExists(tempRoot))) {
      return;
    }
    const now = Date.now();
    const entries = await readdir(tempRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (
        !entry.name.startsWith("import-") &&
        !entry.name.startsWith("import-zip-")
      ) {
        continue;
      }
      const absolute = join(tempRoot, entry.name);
      try {
        const { stat } = await import("node:fs/promises");
        const info = await stat(absolute);
        if (now - info.mtimeMs > this.importTtlMs) {
          if (entry.isDirectory()) {
            await removeDirectoryIfExists(absolute);
          } else {
            await removeFileIfExists(absolute);
          }
        }
      } catch {
        // Ignore cleanup errors for individual entries.
      }
    }

    for (const [id, session] of this.pending) {
      if (now - session.createdAt > this.importTtlMs) {
        await this.discardImport(id);
      }
    }
  }

  async validateUpload(options: {
    filename: string;
    stream: NodeJS.ReadableStream;
  }): Promise<ImportValidateResult> {
    await this.cleanupStaleTemps();
    const importId = randomUUID();
    const zipPath = join(this.dataRoot, "temp", `import-zip-${importId}.zip`);
    const stagingRoot = join(this.dataRoot, "temp", `import-${importId}`);

    this.logger.info(
      { importId, archiveName: options.filename },
      "Project import started",
    );

    try {
      await saveUploadToTemp({
        source: options.stream,
        destinationPath: zipPath,
        maxBytes: this.limits.maxUploadBytes,
      });

      await extractZipSafely({
        zipPath,
        destinationRoot: stagingRoot,
        limits: this.limits,
      });

      const validated = await validateExtractedProject(stagingRoot);
      const suggestedSlug = await this.suggestSlug(validated.project.slug);

      this.pending.set(importId, {
        id: importId,
        createdAt: Date.now(),
        stagingRoot,
        zipPath,
        archiveName: options.filename,
        project: validated.project,
        pageCount: validated.pageCount,
        assetCount: validated.assetCount,
      });

      return {
        importId,
        archiveName: options.filename,
        projectName: validated.project.title,
        suggestedSlug,
        pageCount: validated.pageCount,
        assetCount: validated.assetCount,
        valid: true,
      };
    } catch (error) {
      await removeDirectoryIfExists(stagingRoot).catch(() => undefined);
      await removeFileIfExists(zipPath).catch(() => undefined);
      this.logger.error(
        {
          err: error,
          importId,
          errorCode: error instanceof AppError ? error.code : "IMPORT_FAILED",
        },
        "Project import failed",
      );
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(
        400,
        "IMPORT_FAILED",
        error instanceof Error ? error.message : "Project import failed",
      );
    }
  }

  async commitImport(options: {
    importId: string;
    title: string;
    slug: string;
  }): Promise<ProjectRecord> {
    await this.cleanupStaleTemps();
    const session = this.pending.get(options.importId);
    if (session === undefined) {
      throw new AppError(
        404,
        "IMPORT_FAILED",
        "Import session expired or was not found",
      );
    }

    const title = options.title.trim();
    if (title.length === 0) {
      throw new AppError(
        400,
        "INVALID_PROJECT_TITLE",
        "Project title is required",
      );
    }
    const slug = options.slug.trim().toLowerCase();
    if (!isValidProjectSlug(slug)) {
      throw new AppError(
        400,
        "INVALID_PROJECT_SLUG",
        "Project slug must be lowercase ASCII, use hyphens, and avoid reserved names",
        { slug },
      );
    }

    try {
      const project = await withProjectLock(slug, async () => {
        const paths = this.projects.getPaths(slug);
        if (await pathExists(paths.projectRoot)) {
          throw new AppError(
            409,
            "PROJECT_ALREADY_EXISTS",
            `A project with the slug "${slug}" already exists.\n\nChoose a different project slug.`,
            { slug },
          );
        }

        // Re-validate staging before commit.
        const validated = await validateExtractedProject(session.stagingRoot);
        await mkdir(join(session.stagingRoot, "content"), { recursive: true });
        await mkdir(join(session.stagingRoot, "assets", "images"), {
          recursive: true,
        });

        const now = nowIso();
        const record: ProjectRecord = {
          ...validated.project,
          title,
          slug,
          createdAt: validated.project.createdAt || now,
          updatedAt: now,
        };
        await writeFile(
          join(session.stagingRoot, "lorendoc.json"),
          `${JSON.stringify(record, null, 2)}\n`,
          "utf8",
        );

        await ensureDirectory(paths.projectsRoot);
        await createDirectoryExclusive(paths.projectRoot);
        try {
          const entries = await readdir(session.stagingRoot);
          for (const entry of entries) {
            await rename(
              join(session.stagingRoot, entry),
              join(paths.projectRoot, entry),
            );
          }
        } catch (error) {
          await removeDirectoryIfExists(paths.projectRoot).catch(
            () => undefined,
          );
          throw error;
        }

        return record;
      });

      await this.discardImport(options.importId);
      this.logger.info(
        {
          projectSlug: project.slug,
          importId: options.importId,
          pageCount: session.pageCount,
          assetCount: session.assetCount,
        },
        "Project import completed",
      );
      return project;
    } catch (error) {
      this.logger.error(
        {
          err: error,
          importId: options.importId,
          errorCode: error instanceof AppError ? error.code : "IMPORT_FAILED",
        },
        "Project import failed",
      );
      if (
        error instanceof AppError &&
        error.code === "PROJECT_ALREADY_EXISTS"
      ) {
        throw error;
      }
      await this.discardImport(options.importId);
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(
        500,
        "IMPORT_FAILED",
        error instanceof Error ? error.message : "Project import failed",
      );
    }
  }

  async discardImport(importId: string): Promise<void> {
    const session = this.pending.get(importId);
    if (session === undefined) {
      return;
    }
    this.pending.delete(importId);
    await removeDirectoryIfExists(session.stagingRoot).catch(() => undefined);
    await removeFileIfExists(session.zipPath).catch(() => undefined);
  }

  private async suggestSlug(preferred: string): Promise<string> {
    const base = isValidProjectSlug(preferred) ? preferred : "imported-project";
    if (!(await this.slugExists(base))) {
      return base;
    }
    const imported = `${base}-imported`;
    if (isValidProjectSlug(imported) && !(await this.slugExists(imported))) {
      return imported;
    }
    for (let index = 2; index < 1000; index += 1) {
      const candidate = `${base}-imported-${String(index)}`;
      if (
        isValidProjectSlug(candidate) &&
        !(await this.slugExists(candidate))
      ) {
        return candidate;
      }
    }
    return `${base}-${randomUUID().slice(0, 8)}`;
  }

  private async slugExists(slug: string): Promise<boolean> {
    const paths = this.projects.getPaths(slug);
    return pathExists(paths.projectRoot);
  }
}
