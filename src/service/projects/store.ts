import { readdir } from "node:fs/promises";
import { join } from "node:path";

import type { FastifyBaseLogger } from "fastify";

import {
  assertValidNavigation,
  buildNavigationSnapshot,
  countPages,
  emptyNavigation,
  sanitizeStoredNavigation,
} from "../navigation/layout.js";
import type {
  NavigationDocument,
  NavigationSnapshot,
} from "../navigation/types.js";
import type { ProjectRecord, ProjectSummary } from "./types.js";
import { parseAppearance } from "./appearance.js";
import { isValidProjectSlug } from "../storage/ids.js";
import {
  AppError,
  assertNotSymlink,
  createDirectoryExclusive,
  ensureDirectory,
  joinProjectRelativePath,
  nowIso,
  pathExists,
  readUtf8File,
  removeDirectoryIfExists,
  renamePath,
  resolveInsideRoot,
  slugify,
  withProjectLock,
  writeJsonAtomic,
} from "../storage/fs.js";
import { relative, resolve } from "node:path";
import { realpath } from "node:fs/promises";

const PROJECTS_DIRECTORY = "projects";
const PROJECT_META_FILE = "lorendoc.json";
const NAVIGATION_FILE = "navigation.json";
const CONTENT_DIRECTORY = "content";
const ASSETS_DIRECTORY = "assets";
const IMAGE_DIRECTORY = joinProjectRelativePath(ASSETS_DIRECTORY, "images");

export interface ProjectPaths {
  dataRoot: string;
  projectsRoot: string;
  projectRoot: string;
  projectMetaPath: string;
  navigationPath: string;
  contentRoot: string;
  assetsRoot: string;
  imagesRoot: string;
}

export interface CreateProjectInput {
  title: string;
  slug?: string | undefined;
}

export interface UpdateProjectInput {
  title: string;
  slug?: string | undefined;
}

function createProjectPaths(
  dataRoot: string,
  projectSlug: string,
): ProjectPaths {
  const projectRoot = join(dataRoot, PROJECTS_DIRECTORY, projectSlug);

  return {
    dataRoot,
    projectsRoot: join(dataRoot, PROJECTS_DIRECTORY),
    projectRoot,
    projectMetaPath: join(projectRoot, PROJECT_META_FILE),
    navigationPath: join(projectRoot, NAVIGATION_FILE),
    contentRoot: join(projectRoot, CONTENT_DIRECTORY),
    assetsRoot: join(projectRoot, ASSETS_DIRECTORY),
    imagesRoot: join(projectRoot, IMAGE_DIRECTORY),
  };
}

function normalizeProjectSlug(raw: string): string {
  const slug = raw.trim().toLowerCase();
  if (!isValidProjectSlug(slug)) {
    throw new AppError(
      400,
      "INVALID_PROJECT_SLUG",
      "Project slug must be lowercase ASCII, use hyphens, and avoid reserved names",
      { slug },
    );
  }
  return slug;
}

export type ProjectBusyChecker = (projectSlug: string) => boolean;

export class ProjectStore {
  private exportRoot: string;
  private busyChecker: ProjectBusyChecker | null = null;

  constructor(
    private readonly dataRoot: string,
    private readonly logger: FastifyBaseLogger,
    exportRoot?: string,
  ) {
    this.exportRoot = exportRoot ?? join(dataRoot, "exports");
  }

  setExportRoot(exportRoot: string): void {
    this.exportRoot = exportRoot;
  }

  setBusyChecker(checker: ProjectBusyChecker | null): void {
    this.busyChecker = checker;
  }

  async initialize(): Promise<void> {
    await ensureDirectory(join(this.dataRoot, PROJECTS_DIRECTORY));
    await ensureDirectory(join(this.dataRoot, "temp"));
    await ensureDirectory(join(this.dataRoot, "backups"));
    await ensureDirectory(join(this.dataRoot, "builds"));
    await ensureDirectory(join(this.dataRoot, "build-reports"));
    await ensureDirectory(this.exportRoot);
  }

  private assertNotBusy(projectSlug: string): void {
    if (this.busyChecker?.(projectSlug) === true) {
      throw new AppError(
        409,
        "OPERATION_IN_PROGRESS",
        "A build or export is in progress for this project",
        { projectSlug },
      );
    }
  }

  getPaths(projectSlug: string): ProjectPaths {
    const slug = normalizeProjectSlug(projectSlug);
    return createProjectPaths(this.dataRoot, slug);
  }

  async listProjects(): Promise<ProjectSummary[]> {
    await this.initialize();
    const directory = join(this.dataRoot, PROJECTS_DIRECTORY);
    const entries = await readdir(directory, { withFileTypes: true });
    const projectSlugs = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);

    const projects = await Promise.all(
      projectSlugs.map(async (projectSlug) => {
        try {
          if (!isValidProjectSlug(projectSlug)) {
            return null;
          }

          const paths = this.getPaths(projectSlug);
          if (!(await pathExists(paths.projectMetaPath))) {
            return null;
          }

          const project = await this.readProject(projectSlug);
          const snapshot = await this.readNavigationSnapshot(projectSlug);
          return {
            ...project,
            pageCount: countPages(snapshot.navigation.items),
          };
        } catch (error) {
          this.logger.warn(
            { err: error, projectSlug },
            "Skipping unreadable project directory",
          );
          return null;
        }
      }),
    );

    return projects.filter(
      (project): project is ProjectSummary => project !== null,
    );
  }

  async countProjects(): Promise<number> {
    return (await this.listProjects()).length;
  }

  async createProject(input: CreateProjectInput): Promise<ProjectRecord> {
    const title = input.title.trim();
    if (title.length === 0) {
      throw new AppError(
        400,
        "INVALID_PROJECT_TITLE",
        "Project title is required",
      );
    }

    const slugSource =
      input.slug === undefined || input.slug.trim().length === 0
        ? slugify(title)
        : input.slug;
    const slug = normalizeProjectSlug(slugSource);

    await this.initialize();

    const paths = this.getPaths(slug);
    const timestamp = nowIso();
    const record: ProjectRecord = {
      title,
      slug,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    try {
      await createDirectoryExclusive(paths.projectRoot);
    } catch (error: unknown) {
      if (error instanceof AppError && error.code === "DIRECTORY_EXISTS") {
        throw new AppError(
          409,
          "PROJECT_SLUG_CONFLICT",
          "A project with this slug already exists. Choose another slug.",
          { slug },
        );
      }
      throw error;
    }

    await withProjectLock(slug, async () => {
      await ensureDirectory(paths.contentRoot);
      await ensureDirectory(paths.imagesRoot);
      await writeJsonAtomic(paths.projectMetaPath, record);
      await writeJsonAtomic(paths.navigationPath, emptyNavigation());
    });

    this.logger.info({ projectSlug: slug }, "Created documentation project");
    return record;
  }

  async readProject(projectSlug: string): Promise<ProjectRecord> {
    const slug = normalizeProjectSlug(projectSlug);
    const paths = this.getPaths(slug);

    if (!(await pathExists(paths.projectMetaPath))) {
      throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
    }

    const content = await readUtf8File(paths.projectMetaPath);
    const raw = JSON.parse(content) as Partial<ProjectRecord> & { id?: string };
    const storedSlug = typeof raw.slug === "string" ? raw.slug : slug;

    if (storedSlug !== slug) {
      this.logger.warn(
        { projectSlug: slug, storedSlug },
        "Project metadata slug does not match directory name",
      );
    }

    return {
      title: typeof raw.title === "string" ? raw.title : slug,
      slug,
      createdAt: typeof raw.createdAt === "string" ? raw.createdAt : nowIso(),
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : nowIso(),
      ...(raw.appearance === undefined
        ? {}
        : { appearance: parseAppearance(raw.appearance) }),
    };
  }

  async updateAppearance(
    projectSlug: string,
    input: unknown,
  ): Promise<ProjectRecord> {
    const slug = normalizeProjectSlug(projectSlug);
    const appearance = parseAppearance(input);
    return withProjectLock(slug, async () => {
      const project = await this.readProject(slug);
      for (const name of [appearance.logo, appearance.favicon]) {
        if (!name) continue;
        const path = await this.resolveProjectPath(
          slug,
          joinProjectRelativePath("assets", "images", name),
        );
        if (!(await pathExists(path))) {
          throw new AppError(
            400,
            "INVALID_APPEARANCE",
            "Brand image not found",
          );
        }
        await assertNotSymlink(path);
      }
      if (Object.keys(appearance).length) project.appearance = appearance;
      else delete project.appearance;
      project.updatedAt = nowIso();
      await this.writeProjectRecord(project);
      return project;
    });
  }

  async updateProjectTitle(
    projectSlug: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord> {
    return this.updateProjectRecord(projectSlug, input);
  }

  async updateProjectRecord(
    projectSlug: string,
    input: UpdateProjectInput,
    checkCurrent?: (project: ProjectRecord) => void,
  ): Promise<ProjectRecord> {
    const currentSlug = normalizeProjectSlug(projectSlug);
    const title = input.title.trim();
    if (title.length === 0) {
      throw new AppError(
        400,
        "INVALID_PROJECT_TITLE",
        "Project title is required",
      );
    }

    const nextSlug =
      input.slug === undefined || input.slug.trim().length === 0
        ? currentSlug
        : normalizeProjectSlug(input.slug);

    if (nextSlug === currentSlug) {
      return withProjectLock(currentSlug, async () => {
        const project = await this.readProject(currentSlug);
        checkCurrent?.(project);
        project.title = title;
        project.updatedAt = nowIso();
        await this.writeProjectRecord(project);
        this.logger.info({ projectSlug: currentSlug }, "Updated project title");
        return project;
      });
    }

    this.assertNotBusy(currentSlug);

    const currentPaths = this.getPaths(currentSlug);
    const nextPaths = this.getPaths(nextSlug);

    return withProjectLock(currentSlug, async () => {
      if (!(await pathExists(currentPaths.projectMetaPath))) {
        throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
      }

      if (await pathExists(nextPaths.projectRoot)) {
        throw new AppError(
          409,
          "PROJECT_SLUG_CONFLICT",
          "A project with this slug already exists. Choose another slug.",
          { slug: nextSlug },
        );
      }

      await assertProjectRootInsideProjects(currentPaths);
      const existing = await this.readProject(currentSlug);
      checkCurrent?.(existing);
      await renamePath(currentPaths.projectRoot, nextPaths.projectRoot);

      const { moveBuildArtifacts } = await import("../builder/report.js");
      await moveBuildArtifacts({
        dataRoot: this.dataRoot,
        fromSlug: currentSlug,
        toSlug: nextSlug,
        exportRoot: this.exportRoot,
      });

      const project: ProjectRecord = {
        ...existing,
        title,
        slug: nextSlug,
        updatedAt: nowIso(),
      };
      await this.writeProjectRecord(project);
      this.logger.info(
        { projectSlug: currentSlug, nextSlug },
        "Renamed documentation project",
      );
      return project;
    });
  }

  async deleteProject(projectSlug: string): Promise<void> {
    const slug = normalizeProjectSlug(projectSlug);
    const paths = this.getPaths(slug);

    if (!(await pathExists(paths.projectMetaPath))) {
      throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
    }

    this.assertNotBusy(slug);

    await withProjectLock(slug, async () => {
      if (!(await pathExists(paths.projectMetaPath))) {
        throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
      }

      await assertProjectRootInsideProjects(paths);
      await removeDirectoryIfExists(paths.projectRoot);

      const { removeBuildArtifacts } = await import("../builder/report.js");
      await removeBuildArtifacts({
        dataRoot: this.dataRoot,
        projectSlug: slug,
        exportRoot: this.exportRoot,
      });

      this.logger.info({ projectSlug: slug }, "Deleted documentation project");
    });
  }

  async updateProject(project: ProjectRecord): Promise<void> {
    await this.writeProjectRecord(project);
  }

  async writeProjectRecord(project: ProjectRecord): Promise<void> {
    const paths = this.getPaths(project.slug);
    await writeJsonAtomic(paths.projectMetaPath, project);
  }

  async readNavigation(projectSlug: string): Promise<NavigationDocument> {
    const paths = this.getPaths(projectSlug);
    if (!(await pathExists(paths.navigationPath))) {
      throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
    }

    const content = await readUtf8File(paths.navigationPath);
    const navigation = JSON.parse(content) as NavigationDocument;
    assertValidNavigation(navigation);
    return sanitizeStoredNavigation(navigation);
  }

  async writeNavigation(
    projectSlug: string,
    navigation: NavigationDocument,
  ): Promise<void> {
    const paths = this.getPaths(projectSlug);
    await writeJsonAtomic(
      paths.navigationPath,
      sanitizeStoredNavigation(navigation),
    );
  }

  async readNavigationSnapshot(
    projectSlug: string,
  ): Promise<NavigationSnapshot> {
    const navigation = await this.readNavigation(projectSlug);
    const paths = this.getPaths(projectSlug);
    const snapshot = await buildNavigationSnapshot({
      contentRoot: paths.contentRoot,
      navigation,
    });

    for (const diagnostic of snapshot.diagnostics) {
      this.logger.warn(
        {
          projectSlug,
          code: diagnostic.code,
          id: diagnostic.id,
          path: diagnostic.path,
        },
        diagnostic.message,
      );
    }

    return snapshot;
  }

  async resolveProjectPath(
    projectSlug: string,
    relativePath: string,
  ): Promise<string> {
    const paths = this.getPaths(projectSlug);
    return resolveInsideRoot(paths.projectRoot, relativePath);
  }
}

async function assertProjectRootInsideProjects(
  paths: ProjectPaths,
): Promise<void> {
  await assertNotSymlink(paths.projectRoot);

  const projectsRoot = await realpath(paths.projectsRoot);
  const projectRoot = await realpath(paths.projectRoot);
  const relativeTarget = relative(projectsRoot, projectRoot);

  if (
    relativeTarget === "" ||
    relativeTarget === ".." ||
    relativeTarget.startsWith("../") ||
    relativeTarget.startsWith("..\\") ||
    relativeTarget.includes("/") ||
    relativeTarget.includes("\\")
  ) {
    throw new AppError(
      400,
      "INVALID_PATH",
      "Project path escapes the projects root",
      { projectSlug: relativeTarget },
    );
  }

  if (resolve(projectsRoot, relativeTarget) !== projectRoot) {
    throw new AppError(
      400,
      "INVALID_PATH",
      "Project path escapes the projects root",
      { projectSlug: relativeTarget },
    );
  }
}
