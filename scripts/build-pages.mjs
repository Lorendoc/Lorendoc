import { execFile } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const output = process.argv[2];
if (!output) throw new Error("Usage: node scripts/build-pages.mjs <output>");
const project = "lorendoc-guide";
const data = await mkdtemp(join(tmpdir(), "lorendoc-pages-"));

try {
  const relativeProject = join("projects", project);
  await cp(
    join("documentation-data", relativeProject),
    join(data, relativeProject),
    {
      recursive: true,
    },
  );
  const result = await promisify(execFile)(process.execPath, [
    "dist/service/build-site.js",
    "--data-dir",
    data,
    "--project",
    project,
    "--output",
    resolve(output),
  ]);
  process.stdout.write(result.stdout);
} catch (error) {
  if (typeof error?.stderr === "string") process.stderr.write(error.stderr);
  throw error;
} finally {
  await rm(data, { force: true, recursive: true });
}
