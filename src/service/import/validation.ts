import { parseAppearance } from "../projects/appearance.js";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  assertValidNavigation,
  buildNavigationSnapshot,
  flattenPages,
  sanitizeStoredNavigation,
} from "../navigation/layout.js";
import type { NavigationDocument } from "../navigation/types.js";
import type { ProjectRecord } from "../projects/types.js";
import { isValidProjectSlug } from "../storage/ids.js";
import {
  AppError,
  assertNotSymlink,
  pathExists,
  readUtf8File,
} from "../storage/fs.js";
import { MAX_MARKDOWN_BYTES } from "../markdown/types.js";
import { isIconImage } from "../assets/icon.js";

const IMAGE_SIGNATURES = [
  { extension: ".ico", matches: isIconImage },
  {
    extension: ".png",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    },
  },
  {
    extension: ".jpg",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      );
    },
  },
  {
    extension: ".jpeg",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      );
    },
  },
  {
    extension: ".webp",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 12 &&
        String.fromCharCode(...buffer.slice(0, 4)) === "RIFF" &&
        String.fromCharCode(...buffer.slice(8, 12)) === "WEBP"
      );
    },
  },
  {
    extension: ".gif",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 6 &&
        (String.fromCharCode(...buffer.slice(0, 6)) === "GIF87a" ||
          String.fromCharCode(...buffer.slice(0, 6)) === "GIF89a")
      );
    },
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface ValidatedImportProject {
  project: ProjectRecord;
  navigation: NavigationDocument;
  pageCount: number;
  assetCount: number;
  root: string;
}

async function listAllowedFiles(
  root: string,
): Promise<{ relativePaths: string[]; assetFiles: string[] }> {
  const relativePaths: string[] = [];
  const assetFiles: string[] = [];

  async function walk(dir: string, prefix: string): Promise<void> {
    if (!(await pathExists(dir))) {
      return;
    }
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const absolute = join(dir, entry.name);
      await assertNotSymlink(absolute);
      const relative =
        prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (
          relative === "content" ||
          relative === "assets" ||
          relative === "assets/images" ||
          relative.startsWith("content/")
        ) {
          await walk(absolute, relative);
          continue;
        }
        throw new AppError(
          400,
          "INVALID_PROJECT_STRUCTURE",
          `Unexpected directory in archive: ${relative}`,
        );
      }
      if (!entry.isFile()) {
        throw new AppError(
          400,
          "INVALID_ARCHIVE",
          `Unsupported file type in archive: ${relative}`,
        );
      }
      relativePaths.push(relative);
      if (relative.startsWith("assets/images/")) {
        assetFiles.push(relative);
      }
    }
  }

  await walk(root, "");
  return { relativePaths, assetFiles };
}

export async function validateExtractedProject(
  root: string,
): Promise<ValidatedImportProject> {
  const metaPath = join(root, "lorendoc.json");
  const navigationPath = join(root, "navigation.json");

  if (!(await pathExists(metaPath))) {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      "Archive is missing lorendoc.json",
    );
  }
  if (!(await pathExists(navigationPath))) {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      "Archive is missing navigation.json",
    );
  }

  const { relativePaths, assetFiles } = await listAllowedFiles(root);
  for (const relative of relativePaths) {
    if (
      relative === "lorendoc.json" ||
      relative === "navigation.json" ||
      (relative.startsWith("content/") && relative.endsWith(".md")) ||
      relative.startsWith("assets/images/")
    ) {
      continue;
    }
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      `Unexpected file in archive: ${relative}`,
    );
  }

  let metaRaw: unknown;
  try {
    metaRaw = JSON.parse(await readUtf8File(metaPath));
  } catch {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      "lorendoc.json is not valid JSON",
    );
  }
  if (!isRecord(metaRaw)) {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      "lorendoc.json has an invalid structure",
    );
  }
  if (typeof metaRaw.title !== "string" || metaRaw.title.trim().length === 0) {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      "Project title is required",
    );
  }
  if (typeof metaRaw.slug !== "string" || !isValidProjectSlug(metaRaw.slug)) {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      "Project slug in archive is invalid",
    );
  }

  let navigationRaw: unknown;
  try {
    navigationRaw = JSON.parse(await readUtf8File(navigationPath));
  } catch {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      "navigation.json is not valid JSON",
    );
  }
  if (!isRecord(navigationRaw)) {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      "navigation.json has an invalid structure",
    );
  }
  if (navigationRaw.schemaVersion !== 1) {
    throw new AppError(
      400,
      "UNSUPPORTED_SCHEMA_VERSION",
      "Only schemaVersion 1 projects can be imported",
      { schemaVersion: navigationRaw.schemaVersion },
    );
  }

  const navigation = sanitizeStoredNavigation(
    navigationRaw as unknown as NavigationDocument,
  );
  assertValidNavigation(navigation);

  const contentRoot = join(root, "content");
  const snapshot = await buildNavigationSnapshot({
    contentRoot,
    navigation,
  });
  const blocking = snapshot.diagnostics.filter(
    (diagnostic) =>
      diagnostic.code === "MISSING_FILE" ||
      diagnostic.code === "DUPLICATE_ID" ||
      diagnostic.code === "DUPLICATE_FILE" ||
      diagnostic.code === "INVALID_METADATA",
  );
  if (blocking.length > 0) {
    throw new AppError(
      400,
      "INVALID_PROJECT_STRUCTURE",
      blocking[0]?.message ?? "Invalid navigation or content",
      { diagnostics: blocking },
    );
  }

  for (const page of flattenPages(navigation.items)) {
    const filePath = join(contentRoot, page.file);
    if (!(await pathExists(filePath))) {
      throw new AppError(
        400,
        "INVALID_PROJECT_STRUCTURE",
        `Missing Markdown file ${page.file}`,
      );
    }
    const content = await readUtf8File(filePath);
    if (Buffer.byteLength(content, "utf8") > MAX_MARKDOWN_BYTES) {
      throw new AppError(
        400,
        "IMPORT_LIMIT_EXCEEDED",
        `Markdown file ${page.file} exceeds the maximum size`,
      );
    }
  }

  for (const assetRelative of assetFiles) {
    const absolute = join(root, assetRelative);
    const buffer = await readFile(absolute);
    const lower = assetRelative.toLowerCase();
    const matched = IMAGE_SIGNATURES.some(
      (signature) =>
        lower.endsWith(signature.extension) && signature.matches(buffer),
    );
    if (!matched) {
      throw new AppError(
        400,
        "INVALID_PROJECT_STRUCTURE",
        `Unsupported or invalid asset file: ${assetRelative}`,
      );
    }
  }

  const project: ProjectRecord = {
    ...(metaRaw.appearance === undefined
      ? {}
      : { appearance: parseAppearance(metaRaw.appearance) }),
    title: metaRaw.title.trim(),
    slug: metaRaw.slug,
    createdAt:
      typeof metaRaw.createdAt === "string"
        ? metaRaw.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof metaRaw.updatedAt === "string"
        ? metaRaw.updatedAt
        : new Date().toISOString(),
  };

  return {
    project,
    navigation,
    pageCount: flattenPages(navigation.items).length,
    assetCount: assetFiles.length,
    root,
  };
}
