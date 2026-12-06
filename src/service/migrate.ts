import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { loadConfig } from "./config.js";
import { emptyNavigation } from "./navigation/layout.js";
import type { Page } from "./navigation/types.js";
import {
  createUniqueShortId,
  isShortId,
  isValidProjectSlug,
} from "./storage/ids.js";
import {
  ensureDirectory,
  joinProjectRelativePath,
  pathExists,
  slugify,
  uniqueFileName,
  writeJsonAtomic,
} from "./storage/fs.js";

interface ProjectMetaLike {
  id?: string;
  title?: string;
  slug?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface MetaEntry {
  type?: string;
  title?: string;
  slug?: string;
}

export async function convertAllProjects(dataRoot: string): Promise<void> {
  const projectsRoot = join(dataRoot, "projects");
  await ensureDirectory(projectsRoot);
  await ensureDirectory(join(dataRoot, "backups"));
  await ensureDirectory(join(dataRoot, "temp"));

  const entries = await readdir(projectsRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      await convertProject(dataRoot, entry.name);
    }
  }
}

export async function restoreBackup(
  dataRoot: string,
  backupName: string,
): Promise<void> {
  const backupRoot = join(dataRoot, "backups", backupName);
  const projectBackup = join(backupRoot, "project");
  if (!(await pathExists(projectBackup))) {
    throw new Error(`Backup not found: ${backupRoot}`);
  }

  const meta = JSON.parse(
    await readFile(join(projectBackup, "lorendoc.json"), "utf8"),
  ) as ProjectMetaLike;
  const slug =
    typeof meta.slug === "string" && meta.slug.length > 0
      ? meta.slug
      : backupName;
  const restoreTarget = join(dataRoot, "projects", slug);
  if (await pathExists(restoreTarget)) {
    throw new Error(
      `Cannot restore backup because ${slug} already exists. Move it aside first.`,
    );
  }

  await rename(projectBackup, restoreTarget);
  process.stdout.write(`Restored backup to ${restoreTarget}\n`);
}

async function convertProject(
  dataRoot: string,
  projectDirectoryName: string,
): Promise<void> {
  const projectRoot = join(dataRoot, "projects", projectDirectoryName);
  const metaPath = join(projectRoot, "lorendoc.json");
  const navigationPath = join(projectRoot, "navigation.json");

  if (!(await pathExists(metaPath)) || !(await pathExists(navigationPath))) {
    process.stdout.write(
      `Skipping ${projectDirectoryName}: incomplete project\n`,
    );
    return;
  }

  const meta = JSON.parse(await readFile(metaPath, "utf8")) as ProjectMetaLike;
  const navigationRaw = JSON.parse(await readFile(navigationPath, "utf8")) as {
    schemaVersion?: number;
    items?: unknown;
  };

  if (await isAlreadyFinal(projectRoot, meta, navigationRaw)) {
    process.stdout.write(
      `Skipping ${projectDirectoryName}: already flat-pages project slug layout\n`,
    );
    return;
  }

  process.stdout.write(`Converting ${projectDirectoryName}...\n`);

  const title =
    typeof meta.title === "string" && meta.title.trim().length > 0
      ? meta.title.trim()
      : projectDirectoryName;
  const existingSlugs = new Set(
    (await readdir(join(dataRoot, "projects"), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name),
  );
  existingSlugs.delete(projectDirectoryName);

  const preferredSlug =
    typeof meta.slug === "string" && isValidProjectSlug(meta.slug)
      ? meta.slug
      : slugify(title);
  const projectSlug = allocateProjectSlug(preferredSlug, existingSlugs);

  const usedIds = new Set<string>();
  const usedFiles = new Set<string>();
  const sourceFiles = new Map<string, string>();

  let tree: Page[];
  if (navigationRaw.schemaVersion === 2 && isRecord(navigationRaw.items)) {
    tree = await convertExperimentalV2(
      projectRoot,
      navigationRaw.items,
      usedIds,
      usedFiles,
      sourceFiles,
    );
  } else if (Array.isArray(navigationRaw.items)) {
    tree = await convertArrayTree(
      navigationRaw.items as Array<Record<string, unknown>>,
      usedIds,
      usedFiles,
      sourceFiles,
    );
  } else {
    tree = emptyNavigation().items;
  }

  const stamp = new Date().toISOString().replaceAll(":", "-");
  const backupRoot = join(
    dataRoot,
    "backups",
    `${projectDirectoryName}-${stamp}`,
  );
  await mkdir(backupRoot, { recursive: true });
  await cp(projectRoot, join(backupRoot, "project"), { recursive: true });

  const stagingRoot = join(
    dataRoot,
    "temp",
    `convert-${projectDirectoryName}-${stamp}`,
  );
  await rm(stagingRoot, { recursive: true, force: true });
  await mkdir(join(stagingRoot, "content"), { recursive: true });
  await mkdir(join(stagingRoot, "assets", "images"), { recursive: true });

  const sourceAssets = join(projectRoot, "assets");
  if (await pathExists(sourceAssets)) {
    await cp(sourceAssets, join(stagingRoot, "assets"), { recursive: true });
  }

  for (const page of flatten(tree)) {
    const sourceRelative =
      sourceFiles.get(page.id) ?? guessSourcePath(projectRoot, page);
    const sourceAbsolute = join(projectRoot, sourceRelative);
    const targetAbsolute = join(stagingRoot, "content", page.file);
    let content = `# ${page.title}\n`;
    if (await pathExists(sourceAbsolute)) {
      content = await readFile(sourceAbsolute, "utf8");
    }
    await mkdir(dirname(targetAbsolute), { recursive: true });
    await writeFile(targetAbsolute, content, "utf8");
  }

  const nextMeta = {
    title,
    slug: projectSlug,
    createdAt:
      typeof meta.createdAt === "string"
        ? meta.createdAt
        : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await writeJsonAtomic(join(stagingRoot, "lorendoc.json"), nextMeta);
  await writeJsonAtomic(join(stagingRoot, "navigation.json"), {
    schemaVersion: 1,
    items: tree,
  });

  const finalRoot = join(dataRoot, "projects", projectSlug);
  if (finalRoot === projectRoot) {
    await rm(projectRoot, { recursive: true, force: true });
  } else if (await pathExists(finalRoot)) {
    throw new Error(`Target project directory already exists: ${finalRoot}`);
  } else {
    await rm(projectRoot, { recursive: true, force: true });
  }

  await rename(stagingRoot, finalRoot);
  process.stdout.write(
    `Converted ${projectDirectoryName} -> ${projectSlug} (backup: ${backupRoot})\n`,
  );
}

async function isAlreadyFinal(
  projectRoot: string,
  meta: ProjectMetaLike,
  navigationRaw: { schemaVersion?: number; items?: unknown },
): Promise<boolean> {
  if (
    navigationRaw.schemaVersion !== 1 ||
    !Array.isArray(navigationRaw.items)
  ) {
    return false;
  }
  if (typeof meta.slug !== "string" || !isValidProjectSlug(meta.slug)) {
    return false;
  }
  if (meta.id !== undefined) {
    return false;
  }

  const directoryName = basename(projectRoot);
  if (directoryName !== meta.slug) {
    return false;
  }

  for (const page of flatten(navigationRaw.items as Page[])) {
    if (typeof page.file !== "string" || !page.file.endsWith(".md")) {
      return false;
    }
    const absolute = join(projectRoot, "content", page.file);
    if (!(await pathExists(absolute))) {
      return false;
    }
  }

  return true;
}

function allocateProjectSlug(preferred: string, existing: Set<string>): string {
  const base = isValidProjectSlug(preferred) ? preferred : "project";
  if (!existing.has(base)) {
    return base;
  }

  let index = 2;
  while (existing.has(`${base}-${String(index)}`)) {
    index += 1;
  }
  return `${base}-${String(index)}`;
}

async function convertExperimentalV2(
  projectRoot: string,
  items: Record<string, MetaEntry>,
  usedIds: Set<string>,
  usedFiles: Set<string>,
  sourceFiles: Map<string, string>,
): Promise<Page[]> {
  const contentRoot = join(projectRoot, "content");
  if (!(await pathExists(contentRoot))) {
    return [];
  }

  return walkExperimentalDirectory(
    contentRoot,
    "content",
    items,
    usedIds,
    usedFiles,
    sourceFiles,
  );
}

async function walkExperimentalDirectory(
  absoluteDirectory: string,
  relativeDirectory: string,
  items: Record<string, MetaEntry>,
  usedIds: Set<string>,
  usedFiles: Set<string>,
  sourceFiles: Map<string, string>,
): Promise<Page[]> {
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const ordered = entries
    .map((entry) => ({ entry, parsed: parseOrderedName(entry.name) }))
    .filter(
      (
        item,
      ): item is {
        entry: (typeof entries)[number];
        parsed: { order: number; id: string };
      } => item.parsed !== undefined,
    )
    .sort((left, right) => left.parsed.order - right.parsed.order);

  const pages: Page[] = [];
  for (const { entry, parsed } of ordered) {
    const meta = items[parsed.id] ?? {};
    if (meta.type === "group" || entry.isDirectory()) {
      if (!entry.isDirectory()) {
        continue;
      }
      const children = await walkExperimentalDirectory(
        join(absoluteDirectory, entry.name),
        joinProjectRelativePath(relativeDirectory, entry.name),
        items,
        usedIds,
        usedFiles,
        sourceFiles,
      );
      if (children.length === 0) {
        continue;
      }
      // Promote first child as section root if group had no page body.
      pages.push(...children);
      continue;
    }

    if (!entry.isFile() || !entry.name.endsWith(".md")) {
      continue;
    }

    const title =
      typeof meta.title === "string" && meta.title.length > 0
        ? meta.title
        : parsed.id;
    const page = await allocatePage(title, meta.slug, usedIds, usedFiles);
    sourceFiles.set(
      page.id,
      joinProjectRelativePath(relativeDirectory, entry.name),
    );
    pages.push(page);
  }

  return pages;
}

async function convertArrayTree(
  items: Array<Record<string, unknown>>,
  usedIds: Set<string>,
  usedFiles: Set<string>,
  sourceFiles: Map<string, string>,
): Promise<Page[]> {
  const pages: Page[] = [];
  for (const item of items) {
    if (item.type === "group") {
      const children = Array.isArray(item.children)
        ? await convertArrayTree(
            item.children as Array<Record<string, unknown>>,
            usedIds,
            usedFiles,
            sourceFiles,
          )
        : [];
      pages.push(...children);
      continue;
    }

    const title =
      typeof item.title === "string" && item.title.length > 0
        ? item.title
        : "Untitled";
    const page = await allocatePage(
      title,
      typeof item.slug === "string" ? item.slug : undefined,
      usedIds,
      usedFiles,
      typeof item.id === "string" ? item.id : undefined,
    );

    if (typeof item.file === "string") {
      const relative = item.file.startsWith("content/")
        ? item.file
        : joinProjectRelativePath("content", item.file);
      sourceFiles.set(page.id, relative);
    } else if (typeof item.id === "string") {
      sourceFiles.set(
        page.id,
        joinProjectRelativePath("content", item.id, "index.md"),
      );
    }

    const children = Array.isArray(item.children)
      ? await convertArrayTree(
          item.children as Array<Record<string, unknown>>,
          usedIds,
          usedFiles,
          sourceFiles,
        )
      : [];
    if (children.length > 0) {
      page.children = children;
    }
    pages.push(page);
  }
  return pages;
}

async function allocatePage(
  title: string,
  preferredSlug: string | undefined,
  usedIds: Set<string>,
  usedFiles: Set<string>,
  preferredId?: string,
): Promise<Page> {
  let id: string;
  if (
    preferredId !== undefined &&
    isShortId(preferredId) &&
    !usedIds.has(preferredId)
  ) {
    id = preferredId;
  } else {
    id = await createUniqueShortId((candidate) => usedIds.has(candidate));
  }
  usedIds.add(id);

  const baseSlug = slugify(preferredSlug ?? title);
  let slug = baseSlug;
  let suffix = 2;
  const usedSlugs = new Set(
    [...usedFiles].map((file) => file.replace(/\.md$/, "")),
  );
  while (usedSlugs.has(slug)) {
    slug = `${baseSlug}-${String(suffix)}`;
    suffix += 1;
  }

  const file = uniqueFileName(slug, ".md", usedFiles);
  usedFiles.add(file);

  return {
    id,
    title,
    slug,
    file,
  };
}

function guessSourcePath(_projectRoot: string, page: Page): string {
  return joinProjectRelativePath("content", page.id, "index.md");
}

function parseOrderedName(
  name: string,
): { order: number; id: string } | undefined {
  const match = /^(?<order>\d+)-(?<id>[a-z0-9]+?)(?:\.md)?$/i.exec(name);
  if (match?.groups === undefined) {
    return undefined;
  }
  const id = match.groups.id;
  if (id === undefined) {
    return undefined;
  }
  return {
    order: Number(match.groups.order),
    id: id.toLowerCase(),
  };
}

function flatten(pages: Page[]): Page[] {
  return pages.flatMap((page) => [
    page,
    ...(page.children === undefined ? [] : flatten(page.children)),
  ]);
}

function isRecord(value: unknown): value is Record<string, MetaEntry> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const restoreIndex = process.argv.indexOf("--restore");
  if (restoreIndex >= 0) {
    const backupName = process.argv[restoreIndex + 1];
    if (backupName === undefined) {
      throw new Error("Usage: npm run migrate:storage -- --restore <backup>");
    }
    await restoreBackup(config.DATA_DIR, backupName);
    return;
  }

  await convertAllProjects(config.DATA_DIR);
}

const executedDirectly =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (executedDirectly) {
  main().catch((error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  });
}
