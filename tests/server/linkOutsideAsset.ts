import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// A junction is a real filesystem link and needs no Developer Mode privilege.
export function linkOutsideAsset(
  root: string,
  images: string,
  bytes: string | Buffer,
) {
  const dir = join(root, "outside");
  mkdirSync(dir);
  const target = join(dir, "secret.png");
  writeFileSync(target, bytes);
  const link = join(images, "linked.png");
  try {
    symlinkSync(target, link, "file");
  } catch (error) {
    if (
      process.platform !== "win32" ||
      (error as NodeJS.ErrnoException).code !== "EPERM"
    )
      throw error;
    symlinkSync(dir, link, "junction");
  }
}
