import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createReadStream } from "node:fs";

import { open as openZip, type Entry, type ZipFile } from "yauzl";

import { AppError, ensureDirectory } from "../storage/fs.js";

export interface ImportLimits {
  maxUploadBytes: number;
  maxUncompressedBytes: number;
  maxFiles: number;
  maxFileBytes: number;
  maxPathLength: number;
}

const UNIX_IFMT = 0o170000;
const UNIX_IFLNK = 0o120000;
const UNIX_IFREG = 0o100000;
const UNIX_IFDIR = 0o040000;

export function assertSafeArchivePath(
  fileName: string,
  maxPathLength: number,
): string {
  if (fileName.includes("\0")) {
    throw new AppError(400, "INVALID_ARCHIVE", "Archive path contains NUL");
  }
  if (
    fileName.startsWith("/") ||
    fileName.startsWith("\\") ||
    /^[A-Za-z]:/.test(fileName)
  ) {
    throw new AppError(
      400,
      "INVALID_ARCHIVE",
      "Absolute archive paths are not allowed",
    );
  }

  const normalized = fileName.replaceAll("\\", "/");
  const segments = normalized
    .split("/")
    .filter((segment) => segment.length > 0);
  for (const segment of segments) {
    if (segment === ".." || segment === ".") {
      throw new AppError(
        400,
        "INVALID_ARCHIVE",
        "Archive path escapes the extraction root",
      );
    }
  }

  const relative = segments.join("/");
  if (relative.length === 0) {
    throw new AppError(400, "INVALID_ARCHIVE", "Empty archive path");
  }
  if (relative.length > maxPathLength) {
    throw new AppError(
      400,
      "IMPORT_LIMIT_EXCEEDED",
      "Archive path exceeds the maximum length",
    );
  }
  return relative;
}

function isSymlinkEntry(entry: Entry): boolean {
  const external = entry.externalFileAttributes >>> 16;
  return (external & UNIX_IFMT) === UNIX_IFLNK;
}

function isUnsupportedSpecial(entry: Entry): boolean {
  const external = entry.externalFileAttributes >>> 16;
  const mode = external & UNIX_IFMT;
  if (mode === 0) {
    return false;
  }
  return mode !== UNIX_IFREG && mode !== UNIX_IFDIR && mode !== UNIX_IFLNK;
}

function openZipFile(path: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    openZip(
      path,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zipfile) => {
        if (error !== null) {
          reject(
            new AppError(
              400,
              "INVALID_ARCHIVE",
              error.message || "Invalid ZIP archive",
            ),
          );
          return;
        }
        resolve(zipfile);
      },
    );
  });
}

export async function extractZipSafely(options: {
  zipPath: string;
  destinationRoot: string;
  limits: ImportLimits;
}): Promise<{ fileCount: number; uncompressedBytes: number }> {
  const { zipPath, destinationRoot, limits } = options;
  await ensureDirectory(destinationRoot);

  const zipfile = await openZipFile(zipPath);
  const seen = new Set<string>();
  const seenLower = new Set<string>();
  let fileCount = 0;
  let uncompressedBytes = 0;

  return new Promise((resolve, reject) => {
    const fail = (error: unknown): void => {
      zipfile.close();
      if (error instanceof AppError) {
        reject(error);
        return;
      }
      reject(
        new AppError(
          400,
          "INVALID_ARCHIVE",
          error instanceof Error ? error.message : "Invalid ZIP archive",
        ),
      );
    };

    zipfile.on("error", fail);
    zipfile.readEntry();

    zipfile.on("entry", (entry: Entry) => {
      void (async () => {
        try {
          const rawName = entry.fileName.replaceAll("\\", "/");
          if (rawName.endsWith("/")) {
            const dirPath = assertSafeArchivePath(
              rawName.slice(0, -1),
              limits.maxPathLength,
            );
            await mkdir(join(destinationRoot, dirPath), { recursive: true });
            zipfile.readEntry();
            return;
          }

          if (isSymlinkEntry(entry)) {
            throw new AppError(
              400,
              "INVALID_ARCHIVE",
              "Symbolic links are not allowed in project archives",
            );
          }
          if (isUnsupportedSpecial(entry)) {
            throw new AppError(
              400,
              "INVALID_ARCHIVE",
              "Special files are not allowed in project archives",
            );
          }

          const relativePath = assertSafeArchivePath(
            rawName,
            limits.maxPathLength,
          );
          const lower = relativePath.toLowerCase();
          if (seen.has(relativePath) || seenLower.has(lower)) {
            throw new AppError(
              400,
              "INVALID_ARCHIVE",
              "Duplicate archive entries are not allowed",
            );
          }
          seen.add(relativePath);
          seenLower.add(lower);

          fileCount += 1;
          if (fileCount > limits.maxFiles) {
            throw new AppError(
              400,
              "IMPORT_LIMIT_EXCEEDED",
              "Archive contains too many files",
            );
          }

          const target = join(destinationRoot, relativePath);
          await mkdir(dirname(target), { recursive: true });

          await new Promise<void>((resolveEntry, rejectEntry) => {
            zipfile.openReadStream(entry, (error, readStream) => {
              if (error !== null) {
                rejectEntry(
                  error instanceof Error
                    ? error
                    : new Error("Failed to read archive entry"),
                );
                return;
              }

              let written = 0;
              readStream.on("data", (chunk: Buffer) => {
                written += chunk.length;
                uncompressedBytes += chunk.length;
                if (written > limits.maxFileBytes) {
                  readStream.destroy();
                  rejectEntry(
                    new AppError(
                      400,
                      "IMPORT_LIMIT_EXCEEDED",
                      "Archive entry exceeds the maximum file size",
                    ),
                  );
                  return;
                }
                if (uncompressedBytes > limits.maxUncompressedBytes) {
                  readStream.destroy();
                  rejectEntry(
                    new AppError(
                      400,
                      "IMPORT_LIMIT_EXCEEDED",
                      "Archive exceeds the maximum uncompressed size",
                    ),
                  );
                }
              });

              const writeStream = createWriteStream(target);
              pipeline(readStream, writeStream)
                .then(() => {
                  resolveEntry();
                })
                .catch((pipelineError: unknown) => {
                  rejectEntry(
                    pipelineError instanceof Error
                      ? pipelineError
                      : new Error("Failed to extract archive entry"),
                  );
                });
            });
          });

          zipfile.readEntry();
        } catch (error) {
          fail(error);
        }
      })();
    });

    zipfile.on("end", () => {
      zipfile.close();
      resolve({ fileCount, uncompressedBytes });
    });
  });
}

export async function saveUploadToTemp(options: {
  source: NodeJS.ReadableStream;
  destinationPath: string;
  maxBytes: number;
}): Promise<number> {
  await ensureDirectory(dirname(options.destinationPath));
  let written = 0;
  const writeStream = createWriteStream(options.destinationPath);

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (error: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      writeStream.destroy();
      reject(error);
    };

    options.source.on("data", (chunk: Buffer) => {
      written += chunk.length;
      if (written > options.maxBytes) {
        fail(
          new AppError(
            400,
            "IMPORT_LIMIT_EXCEEDED",
            "Uploaded archive exceeds the maximum size",
          ),
        );
        return;
      }
      const canContinue = writeStream.write(chunk);
      if (!canContinue) {
        options.source.pause();
        writeStream.once("drain", () => {
          options.source.resume();
        });
      }
    });
    options.source.on("error", (error) => {
      fail(error instanceof Error ? error : new Error("Upload stream failed"));
    });
    options.source.on("end", () => {
      writeStream.end();
    });
    writeStream.on("finish", () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    writeStream.on("error", (error) => {
      fail(error instanceof Error ? error : new Error("Temp write failed"));
    });
  });

  return written;
}

export function openZipReadStream(
  path: string,
): ReturnType<typeof createReadStream> {
  return createReadStream(path);
}
