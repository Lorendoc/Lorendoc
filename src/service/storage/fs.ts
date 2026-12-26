import { createHash, randomUUID } from "node:crypto";
import {
  access,
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export class AppError extends Error {
  statusCode: number;
  code: string;
  details: Record<string, unknown> | undefined;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

const projectLocks = new Map<string, Promise<void>>();

export function createRevision(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export async function ensureDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function createDirectoryExclusive(path: string): Promise<void> {
  try {
    await mkdir(path, { recursive: false });
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as NodeJS.ErrnoException).code === "EEXIST"
    ) {
      throw new AppError(409, "DIRECTORY_EXISTS", "Directory already exists", {
        path,
      });
    }

    throw error;
  }
}

export async function renamePath(from: string, to: string): Promise<void> {
  await ensureDirectory(dirname(to));
  await rename(from, to);
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export function assertSafeRelativePath(path: string): void {
  if (path.includes("\0")) {
    throw new AppError(400, "INVALID_PATH", "Paths must not contain NUL bytes");
  }

  if (
    path.startsWith("/") ||
    path.startsWith("\\") ||
    /^[A-Za-z]:/.test(path)
  ) {
    throw new AppError(400, "INVALID_PATH", "Absolute paths are not allowed");
  }
}

export async function resolveInsideRoot(
  root: string,
  relativePath: string,
): Promise<string> {
  assertSafeRelativePath(relativePath);

  const resolvedRoot = await realpath(root);
  const targetPath = resolve(resolvedRoot, relativePath);
  const relativeTarget = relative(resolvedRoot, targetPath);

  if (
    relativeTarget === ".." ||
    relativeTarget.startsWith("../") ||
    relativeTarget.startsWith("..\\")
  ) {
    throw new AppError(400, "INVALID_PATH", "Path escapes the project root");
  }

  const parentPath = dirname(targetPath);
  const resolvedParent = await realpath(parentPath).catch(async () => {
    await mkdir(parentPath, { recursive: true });
    return realpath(parentPath);
  });

  const relativeParent = relative(resolvedRoot, resolvedParent);
  if (
    relativeParent === ".." ||
    relativeParent.startsWith("../") ||
    relativeParent.startsWith("..\\")
  ) {
    throw new AppError(400, "INVALID_PATH", "Path escapes the project root");
  }

  return targetPath;
}

export async function assertNotSymlink(path: string): Promise<void> {
  const fileStat = await lstat(path);
  if (fileStat.isSymbolicLink()) {
    throw new AppError(
      400,
      "SYMLINK_NOT_ALLOWED",
      "Symbolic links are not allowed",
    );
  }
}

export async function readUtf8File(path: string): Promise<string> {
  await assertNotSymlink(path);
  return readFile(path, "utf8");
}

export async function writeFileAtomic(
  path: string,
  content: string | Uint8Array,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tempPath = `${path}.${randomUUID()}.tmp`;
  await writeFile(tempPath, content);
  await rename(tempPath, path);
}

export async function writeJsonAtomic(
  path: string,
  value: unknown,
): Promise<void> {
  const content = `${JSON.stringify(value, null, 2)}\n`;
  await writeFileAtomic(path, content);
}

export async function removeFileIfExists(path: string): Promise<void> {
  await unlink(path).catch((error: unknown) => {
    if (!(error instanceof Error) || !("code" in error)) {
      throw error;
    }

    const fileError = error as NodeJS.ErrnoException;
    if (fileError.code !== "ENOENT") {
      throw error;
    }
  });
}

export async function removeDirectoryIfExists(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}

export async function copyFileSafe(
  source: string,
  target: string,
): Promise<void> {
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target, fsConstants.COPYFILE_EXCL);
}

export async function getFileSize(path: string): Promise<number> {
  return (await stat(path)).size;
}

export async function listFiles(path: string): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true }).catch(
    (error: unknown) => {
      if (
        error instanceof Error &&
        "code" in error &&
        (error as NodeJS.ErrnoException).code === "ENOENT"
      ) {
        return [];
      }

      throw error;
    },
  );

  return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
}

export async function withProjectLock<T>(
  projectId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = projectLocks.get(projectId) ?? Promise.resolve();
  let release: (() => void) | undefined;

  const current = new Promise<void>((resolvePromise) => {
    release = resolvePromise;
  });

  const queued = previous.then(() => current);
  projectLocks.set(projectId, queued);

  await previous;

  try {
    return await operation();
  } finally {
    release?.();
    if (projectLocks.get(projectId) === queued) {
      projectLocks.delete(projectId);
    }
  }
}

export function toPosixPath(...segments: string[]): string {
  return segments.join("/").replaceAll("//", "/");
}

const CYRILLIC_TRANSLITERATION: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "iu",
  я: "ia",
  і: "i",
  ї: "i",
  є: "ie",
  ґ: "g",
};

export function slugify(input: string): string {
  const lowered = input.toLowerCase().trim().normalize("NFKD");
  let transliterated = "";

  for (const character of lowered) {
    if (/\p{M}/u.test(character)) {
      continue;
    }
    transliterated += CYRILLIC_TRANSLITERATION[character] ?? character;
  }

  const normalized = transliterated
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized.length > 0 ? normalized : "untitled";
}

export function uniqueName(
  base: string,
  existing: Set<string>,
  suffix = "",
): string {
  let index = 0;
  let candidate = `${base}${suffix}`;

  while (existing.has(candidate)) {
    index += 1;
    candidate = `${base}-${String(index)}${suffix}`;
  }

  return candidate;
}

export function uniqueFileName(
  baseName: string,
  extension: string,
  existing: Set<string>,
): string {
  const first = `${baseName}${extension}`;
  if (!existing.has(first)) {
    return first;
  }

  let index = 2;
  let candidate = `${baseName}-${String(index)}${extension}`;
  while (existing.has(candidate)) {
    index += 1;
    candidate = `${baseName}-${String(index)}${extension}`;
  }
  return candidate;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function joinProjectRelativePath(...segments: string[]): string {
  return join(...segments).replaceAll("\\", "/");
}
