import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, resolve, relative } from "node:path";

import type { FastifyInstance, FastifyReply } from "fastify";

import type { ProjectStore } from "../projects/store.js";
import { AppError, pathExists } from "../storage/fs.js";
import { BuilderService } from "./builder.js";
import { acquireBuildReadLock, buildOutputPath } from "./replace.js";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export function registerBuilderRoutes(
  app: FastifyInstance,
  options: {
    dataRoot: string;
    projects: ProjectStore;
    builder: BuilderService;
  },
): void {
  const { dataRoot, projects, builder } = options;

  app.post("/api/v1/projects/:projectSlug/build", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    await projects.readProject(projectSlug);
    return builder.buildProject(projectSlug);
  });

  app.get("/api/v1/projects/:projectSlug/build", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    return builder.getBuildStatus(projectSlug);
  });

  app.get("/preview-build/:projectSlug", async (request, reply) => {
    const { projectSlug } = request.params as { projectSlug: string };
    return serveBuildFile(dataRoot, projects, projectSlug, "", reply);
  });

  app.get("/preview-build/:projectSlug/*", async (request, reply) => {
    const params = request.params as {
      projectSlug: string;
      "*": string;
    };
    return serveBuildFile(
      dataRoot,
      projects,
      params.projectSlug,
      params["*"],
      reply,
    );
  });
}

async function serveBuildFile(
  dataRoot: string,
  projects: ProjectStore,
  projectSlug: string,
  requestPath: string,
  reply: FastifyReply,
): Promise<void> {
  await projects.readProject(projectSlug);
  const buildRoot = buildOutputPath(dataRoot, projectSlug);
  if (!(await pathExists(buildRoot))) {
    throw new AppError(
      404,
      "BUILD_NOT_FOUND",
      "No successful build is available for this project",
    );
  }

  const release = await acquireBuildReadLock(projectSlug);
  reply.raw.on("close", () => {
    release();
  });

  const resolvedRoot = resolve(buildRoot);
  const requested = requestPath
    .split("/")
    .filter(
      (segment) => segment.length > 0 && segment !== "." && segment !== "..",
    )
    .join("/");

  let candidate = resolve(resolvedRoot, requested);
  const relativePath = relative(resolvedRoot, candidate);
  if (relativePath.startsWith("..") || relativePath.includes("..\\")) {
    release();
    throw new AppError(400, "INVALID_PATH", "Path escapes the build root");
  }

  if (await pathExists(candidate)) {
    const fileStat = await stat(candidate);
    if (fileStat.isDirectory()) {
      candidate = join(candidate, "index.html");
    }
  } else if (extname(candidate) === "") {
    const asIndex = join(candidate, "index.html");
    if (await pathExists(asIndex)) {
      candidate = asIndex;
    }
  }

  if (!(await pathExists(candidate))) {
    release();
    throw new AppError(404, "BUILD_FILE_NOT_FOUND", "Build file not found");
  }

  const type =
    CONTENT_TYPES[extname(candidate).toLowerCase()] ??
    "application/octet-stream";
  const stream = createReadStream(candidate);
  stream.on("error", () => {
    release();
  });
  stream.on("close", () => {
    release();
  });
  await reply.type(type).send(stream);
}
