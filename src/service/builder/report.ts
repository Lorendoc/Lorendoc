import { dirname, join } from "node:path";
import { readdir, stat } from "node:fs/promises";

import {
  ensureDirectory,
  pathExists,
  readUtf8File,
  removeFileIfExists,
  renamePath,
  writeJsonAtomic,
} from "../storage/fs.js";
import { buildOutputPath, buildReportPath } from "./replace.js";
import {
  BUILDER_VERSION,
  BUILD_DIAGNOSTIC_CODES,
  type BuildAttemptInfo,
  type BuildDiagnostic,
  type BuildFreshness,
  type BuildMetadataDocument,
  type BuildReport,
  type BuildResult,
  type BuildResultStatus,
  type BuildStatus,
  type SuccessfulBuildInfo,
} from "./types.js";

export function displayOutputDirectory(projectSlug: string): string {
  return `data/builds/${projectSlug}/`;
}

export async function directorySizeBytes(root: string): Promise<number> {
  if (!(await pathExists(root))) {
    return 0;
  }

  let total = 0;

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const absolute = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute);
      } else if (entry.isFile()) {
        total += (await stat(absolute)).size;
      }
    }
  }

  await walk(root);
  return total;
}

export async function buildDirectoryAvailable(
  dataRoot: string,
  projectSlug: string,
): Promise<boolean> {
  const output = buildOutputPath(dataRoot, projectSlug);
  return pathExists(join(output, "index.html"));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseDiagnostics(value: unknown): BuildDiagnostic[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is BuildDiagnostic =>
      isRecord(item) &&
      (item.severity === "error" || item.severity === "warning") &&
      typeof item.code === "string" &&
      typeof item.message === "string",
  );
}

function parseSuccessfulBuild(value: unknown): SuccessfulBuildInfo | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.builtAt !== "string" ||
    typeof value.durationMs !== "number" ||
    typeof value.pageCount !== "number" ||
    typeof value.assetCount !== "number"
  ) {
    return null;
  }
  return {
    builtAt: value.builtAt,
    durationMs: value.durationMs,
    pageCount: value.pageCount,
    assetCount: value.assetCount,
    sizeBytes: typeof value.sizeBytes === "number" ? value.sizeBytes : 0,
    warnings: parseDiagnostics(value.warnings),
    sourceHash: typeof value.sourceHash === "string" ? value.sourceHash : "",
  };
}

function parseAttempt(value: unknown): BuildAttemptInfo | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    (value.status !== "running" &&
      value.status !== "success" &&
      value.status !== "completed_with_warnings" &&
      value.status !== "failed") ||
    typeof value.startedAt !== "string"
  ) {
    return null;
  }
  return {
    status: value.status,
    startedAt: value.startedAt,
    ...(typeof value.finishedAt === "string"
      ? { finishedAt: value.finishedAt }
      : {}),
    ...(typeof value.durationMs === "number"
      ? { durationMs: value.durationMs }
      : {}),
    ...(value.errors === undefined
      ? {}
      : { errors: parseDiagnostics(value.errors) }),
    ...(value.warnings === undefined
      ? {}
      : { warnings: parseDiagnostics(value.warnings) }),
  };
}

/** Migrate Phase 4 flat reports into schemaVersion 1 metadata. */
export function migrateLegacyReport(
  raw: Record<string, unknown>,
  projectSlug: string,
): BuildMetadataDocument {
  const projectTitle =
    typeof raw.projectTitle === "string" ? raw.projectTitle : projectSlug;
  const outputDirectory =
    typeof raw.outputDirectory === "string"
      ? raw.outputDirectory
      : displayOutputDirectory(projectSlug);

  if (raw.schemaVersion === 1) {
    return {
      schemaVersion: 1,
      projectSlug,
      projectTitle,
      builderVersion:
        typeof raw.builderVersion === "number"
          ? raw.builderVersion
          : BUILDER_VERSION,
      outputDirectory,
      lastSuccessfulBuild: parseSuccessfulBuild(raw.lastSuccessfulBuild),
      lastBuildAttempt: parseAttempt(raw.lastBuildAttempt),
    };
  }

  const status = raw.status;
  const finishedAt =
    typeof raw.finishedAt === "string"
      ? raw.finishedAt
      : new Date(0).toISOString();
  const durationMs = typeof raw.durationMs === "number" ? raw.durationMs : 0;
  const pageCount = typeof raw.pageCount === "number" ? raw.pageCount : 0;
  const assetCount = typeof raw.assetCount === "number" ? raw.assetCount : 0;
  const warnings = parseDiagnostics(raw.warnings);
  const errors = parseDiagnostics(raw.errors);
  const state = raw.state;

  let lastSuccessfulBuild: SuccessfulBuildInfo | null = null;
  if (
    status === "success" ||
    status === "completed_with_warnings" ||
    state === "completed" ||
    state === "completed_with_warnings"
  ) {
    lastSuccessfulBuild = {
      builtAt: finishedAt,
      durationMs,
      pageCount,
      assetCount,
      sizeBytes: 0,
      warnings,
      sourceHash: "",
    };
  }

  let lastBuildAttempt: BuildAttemptInfo | null = null;
  if (typeof status === "string" || typeof state === "string") {
    const attemptStatus =
      state === "building"
        ? "running"
        : status === "failed" || state === "failed"
          ? "failed"
          : status === "completed_with_warnings" ||
              state === "completed_with_warnings"
            ? "completed_with_warnings"
            : status === "success" || state === "completed"
              ? "success"
              : null;
    if (attemptStatus !== null) {
      lastBuildAttempt = {
        status: attemptStatus,
        startedAt: finishedAt,
        ...(attemptStatus === "running" ? {} : { finishedAt, durationMs }),
        ...(attemptStatus === "failed" ? { errors } : {}),
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    }
  }

  return {
    schemaVersion: 1,
    projectSlug,
    projectTitle,
    builderVersion: BUILDER_VERSION,
    outputDirectory,
    lastSuccessfulBuild,
    lastBuildAttempt,
  };
}

export async function readBuildMetadata(
  dataRoot: string,
  projectSlug: string,
): Promise<BuildMetadataDocument | null> {
  const reportPath = buildReportPath(dataRoot, projectSlug);
  if (!(await pathExists(reportPath))) {
    return null;
  }
  const raw = JSON.parse(await readUtf8File(reportPath)) as Record<
    string,
    unknown
  >;
  return migrateLegacyReport(raw, projectSlug);
}

export async function writeBuildMetadata(
  dataRoot: string,
  metadata: BuildMetadataDocument,
): Promise<void> {
  const reportPath = buildReportPath(dataRoot, metadata.projectSlug);
  await ensureDirectory(dirname(reportPath));
  await writeJsonAtomic(reportPath, metadata);
}

export function computeFreshness(options: {
  buildAvailable: boolean;
  lastSuccessfulBuild: SuccessfulBuildInfo | null;
  currentSourceHash: string | null;
}): BuildFreshness {
  if (!options.buildAvailable && options.lastSuccessfulBuild === null) {
    return "not_built";
  }
  if (!options.buildAvailable) {
    return "unknown";
  }
  if (
    options.lastSuccessfulBuild === null ||
    options.lastSuccessfulBuild.sourceHash.length === 0 ||
    options.currentSourceHash === null
  ) {
    return "unknown";
  }
  return options.lastSuccessfulBuild.sourceHash === options.currentSourceHash
    ? "up_to_date"
    : "outdated";
}

export function metadataToReport(options: {
  metadata: BuildMetadataDocument | null;
  projectSlug: string;
  projectTitle: string;
  buildAvailable: boolean;
  freshness: BuildFreshness;
  inMemoryBuilding?: boolean;
}): BuildReport {
  const metadata = options.metadata;
  const success = metadata?.lastSuccessfulBuild ?? null;
  const attempt = metadata?.lastBuildAttempt ?? null;
  const building =
    options.inMemoryBuilding === true || attempt?.status === "running";

  let state: BuildStatus = "not_built";
  let status: BuildResultStatus = "failed";

  if (building) {
    state = "building";
    status = "failed";
  } else if (attempt?.status === "failed") {
    state = "failed";
    status = "failed";
  } else if (
    attempt?.status === "completed_with_warnings" ||
    (success !== null && success.warnings.length > 0)
  ) {
    state = "completed_with_warnings";
    status = "completed_with_warnings";
  } else if (success !== null || options.buildAvailable) {
    state = options.buildAvailable ? "completed" : "not_built";
    status = "success";
  }

  return {
    schemaVersion: 1,
    builderVersion: metadata?.builderVersion ?? BUILDER_VERSION,
    projectSlug: options.projectSlug,
    projectTitle: metadata?.projectTitle ?? options.projectTitle,
    status,
    state,
    pageCount: success?.pageCount ?? 0,
    assetCount: success?.assetCount ?? 0,
    durationMs: success?.durationMs ?? 0,
    sizeBytes: success?.sizeBytes ?? 0,
    outputDirectory:
      metadata?.outputDirectory ?? displayOutputDirectory(options.projectSlug),
    warnings: success?.warnings ?? [],
    errors: attempt?.errors ?? [],
    hasPreviousBuild: options.buildAvailable,
    finishedAt:
      attempt?.finishedAt ?? success?.builtAt ?? new Date(0).toISOString(),
    buildAvailable: options.buildAvailable,
    freshness: options.freshness,
    lastSuccessfulBuild: success,
    lastBuildAttempt: attempt,
    ...(success?.sourceHash !== undefined && success.sourceHash.length > 0
      ? { sourceHash: success.sourceHash }
      : {}),
  };
}

export function emptyMetadata(
  projectSlug: string,
  projectTitle: string,
): BuildMetadataDocument {
  return {
    schemaVersion: 1,
    projectSlug,
    projectTitle,
    builderVersion: BUILDER_VERSION,
    outputDirectory: displayOutputDirectory(projectSlug),
    lastSuccessfulBuild: null,
    lastBuildAttempt: null,
  };
}

export function applyRunningAttempt(
  metadata: BuildMetadataDocument,
  startedAt: string,
): BuildMetadataDocument {
  return {
    ...metadata,
    lastBuildAttempt: {
      status: "running",
      startedAt,
    },
  };
}

export function applySuccessfulAttempt(
  metadata: BuildMetadataDocument,
  result: BuildResult,
  sourceHash: string,
  sizeBytes: number,
): BuildMetadataDocument {
  const status =
    result.status === "completed_with_warnings"
      ? "completed_with_warnings"
      : "success";
  return {
    ...metadata,
    projectTitle: result.projectTitle,
    outputDirectory: result.outputDirectory,
    lastSuccessfulBuild: {
      builtAt: result.finishedAt,
      durationMs: result.durationMs,
      pageCount: result.pageCount,
      assetCount: result.assetCount,
      sizeBytes,
      warnings: result.warnings,
      sourceHash,
    },
    lastBuildAttempt: {
      status,
      startedAt: new Date(
        Date.parse(result.finishedAt) - result.durationMs,
      ).toISOString(),
      finishedAt: result.finishedAt,
      durationMs: result.durationMs,
      warnings: result.warnings,
    },
  };
}

export function applyFailedAttempt(
  metadata: BuildMetadataDocument,
  result: BuildResult,
  startedAt: string,
): BuildMetadataDocument {
  return {
    ...metadata,
    projectTitle: result.projectTitle,
    lastBuildAttempt: {
      status: "failed",
      startedAt,
      finishedAt: result.finishedAt,
      durationMs: result.durationMs,
      errors: result.errors,
      warnings: result.warnings,
    },
  };
}

export function interruptStaleRunningAttempts(
  metadata: BuildMetadataDocument,
): BuildMetadataDocument {
  if (metadata.lastBuildAttempt?.status !== "running") {
    return metadata;
  }
  return {
    ...metadata,
    lastBuildAttempt: {
      status: "failed",
      startedAt: metadata.lastBuildAttempt.startedAt,
      finishedAt: new Date().toISOString(),
      errors: [
        {
          severity: "error",
          code: BUILD_DIAGNOSTIC_CODES.BUILD_INTERRUPTED,
          message: "Build was interrupted by an application restart",
        },
      ],
    },
  };
}

export async function moveBuildArtifacts(options: {
  dataRoot: string;
  fromSlug: string;
  toSlug: string;
  exportRoot: string;
}): Promise<void> {
  const { dataRoot, fromSlug, toSlug, exportRoot } = options;

  const fromBuild = buildOutputPath(dataRoot, fromSlug);
  const toBuild = buildOutputPath(dataRoot, toSlug);
  if (await pathExists(fromBuild)) {
    if (await pathExists(toBuild)) {
      throw new Error(`Build directory already exists for ${toSlug}`);
    }
    await renamePath(fromBuild, toBuild);
  }

  const fromReport = buildReportPath(dataRoot, fromSlug);
  if (await pathExists(fromReport)) {
    const raw = JSON.parse(await readUtf8File(fromReport)) as Record<
      string,
      unknown
    >;
    const migrated = migrateLegacyReport(raw, toSlug);
    migrated.projectSlug = toSlug;
    migrated.outputDirectory = displayOutputDirectory(toSlug);
    await writeBuildMetadata(dataRoot, migrated);
    await removeFileIfExists(fromReport);
  }

  const fromExport = join(exportRoot, fromSlug);
  const toExport = join(exportRoot, toSlug);
  if ((await pathExists(fromExport)) && !(await pathExists(toExport))) {
    await renamePath(fromExport, toExport);
  }
}

export async function removeBuildArtifacts(options: {
  dataRoot: string;
  projectSlug: string;
  exportRoot: string;
}): Promise<void> {
  const { dataRoot, projectSlug, exportRoot } = options;
  const { removeDirectoryIfExists } = await import("../storage/fs.js");

  const buildDir = buildOutputPath(dataRoot, projectSlug);
  if (await pathExists(buildDir)) {
    await removeDirectoryIfExists(buildDir);
  }

  const reportPath = buildReportPath(dataRoot, projectSlug);
  await removeFileIfExists(reportPath);

  const exportDir = join(exportRoot, projectSlug);
  if (await pathExists(exportDir)) {
    await removeDirectoryIfExists(exportDir);
  }
}
