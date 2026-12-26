import { cp, lstat, mkdtemp, rename, rm } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { parseArgs } from "node:util";

import { buildApp } from "./app.js";
import { BuilderService } from "./builder/builder.js";
import { ProjectStore } from "./projects/store.js";

function isInside(root: string, target: string): boolean {
  const path = relative(root, target);
  return (
    path === "" ||
    (!path.startsWith(".." + sep) && path !== ".." && !isAbsolute(path))
  );
}

async function main() {
  const { values } = parseArgs({
    options: {
      "data-dir": { type: "string", default: "data" },
      project: { type: "string" },
      output: { type: "string" },
      help: { type: "boolean" },
    },
  });
  const usage =
    "node dist/service/build-site.js --data-dir <data> --project <slug> --output <new-directory>";
  if (values.help) {
    console.log(usage);
    return;
  }
  if (!values.project || !values.output) throw Error(usage);

  const dataRoot = resolve(values["data-dir"]);
  const output = resolve(values.output);
  if (isInside(dataRoot, output) || isInside(output, dataRoot))
    throw Error("The output must be outside the data directory.");
  const existing = await lstat(output).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  });
  if (existing) throw Error("The output path already exists.");

  const app = buildApp({ dataRoot });
  try {
    const projects = new ProjectStore(dataRoot, app.log);
    const builder = new BuilderService(projects, dataRoot, app.log);
    await projects.initialize();
    await builder.initialize();
    const result = await builder.buildProject(values.project);
    for (const diagnostic of [...result.warnings, ...result.errors])
      console.error(diagnostic.code + " " + diagnostic.message);
    if (
      result.status !== "success" &&
      result.status !== "completed_with_warnings"
    )
      throw Error("Static build failed.");

    const stage = await mkdtemp(
      join(dirname(output), "." + basename(output) + "-"),
    );
    try {
      const site = join(stage, "site");
      await cp(join(dataRoot, "builds", result.projectSlug), site, {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
      await rename(site, output);
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
    console.log(
      JSON.stringify({
        output,
        status: result.status,
        pages: result.pageCount,
      }),
    );
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
