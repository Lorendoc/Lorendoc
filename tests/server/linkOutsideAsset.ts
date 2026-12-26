import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Some restricted Windows environments prohibit junctions as well as symlinks.
export function linkOutsideAsset(
  root: string,
  images: string,
  bytes: string | Buffer,
): boolean {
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
    try {
      symlinkSync(dir, link, "junction");
    } catch (junctionError) {
      const code = (junctionError as NodeJS.ErrnoException).code;
      if (code === "EPERM" || code === "EACCES") return false;
      throw junctionError;
    }
  }
  return true;
}
