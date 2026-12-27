import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "src/web/viewer/viewer.css");
const targetDir = join(root, "dist/viewer-static");
const target = join(targetDir, "viewer.css");

await mkdir(targetDir, { recursive: true });
await copyFile(
  join(root, "src/web/public/favicon.ico"),
  join(targetDir, "favicon.ico"),
);
await copyFile(
  join(root, "node_modules/mermaid/dist/mermaid.min.js"),
  join(targetDir, "mermaid.min.js"),
);
const extensions = join(root, "src/web/content/extensions/extensions.css");
await writeFile(
  target,
  [await readFile(source, "utf8"), await readFile(extensions, "utf8")].join(
    "\n",
  ),
);
console.log(`Copied ${source} -> ${target}`);
