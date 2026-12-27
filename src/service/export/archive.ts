import { createReadStream, type ReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { Readable } from "node:stream";

import { ZipFile } from "yazl";

import { assertNotSymlink, pathExists } from "../storage/fs.js";

export async function listFilesRecursive(
  root: string,
): Promise<Array<{ absolutePath: string; archivePath: string }>> {
  const files: Array<{ absolutePath: string; archivePath: string }> = [];

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const absolutePath = join(dir, entry.name);
      await assertNotSymlink(absolutePath);
      if (entry.isDirectory()) {
        await walk(absolutePath);
      } else if (entry.isFile()) {
        const archivePath = relative(root, absolutePath).split(sep).join("/");
        files.push({ absolutePath, archivePath });
      }
    }
  }

  if (await pathExists(root)) {
    await walk(root);
  }
  return files;
}

export function createZipStreamFromDirectory(
  files: Array<{ absolutePath: string; archivePath: string }>,
): Readable {
  const zipfile = new ZipFile();
  const output = zipfile.outputStream as unknown as Readable;
  let activeFile: ReadStream | undefined;
  zipfile.on("error", (error: Error) => {
    output.destroy(error);
  });
  output.once("close", () => {
    activeFile?.destroy();
  });
  for (const file of files) {
    zipfile.addReadStreamLazy(file.archivePath, { compress: true }, (ready) => {
      const stream = createReadStream(file.absolutePath);
      activeFile = stream;
      stream.once("error", (error) => {
        output.destroy(error);
      });
      ready(null, stream);
    });
  }
  zipfile.end();
  return output;
}

export async function createZipStreamFromRoot(
  root: string,
): Promise<{ stream: Readable; fileCount: number }> {
  const files = await listFilesRecursive(root);
  return {
    stream: createZipStreamFromDirectory(files),
    fileCount: files.length,
  };
}

export async function totalSizeOfFiles(
  files: Array<{ absolutePath: string }>,
): Promise<number> {
  let total = 0;
  for (const file of files) {
    total += (await stat(file.absolutePath)).size;
  }
  return total;
}
