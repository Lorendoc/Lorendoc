import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "src/web/viewer/viewer.css");
const targetDir = join(root, "dist/viewer-static");
const target = join(targetDir, "viewer.css");

await mkdir(targetDir, { recursive: true });
await copyFile(source, target);
console.log(`Copied ${source} -> ${target}`);
