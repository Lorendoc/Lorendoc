import type { Diagnostic } from "../markdown/types.js";
import type { Appearance } from "../projects/appearance.js";

export type BuildStatus =
  "not_built" | "building" | "completed" | "completed_with_warnings" | "failed";

export type BuildFreshness =
  "not_built" | "up_to_date" | "outdated" | "unknown";

export interface BuildRoute {
  pageId: string;
  title: string;
  sourceFile: string;
  slugPath: string[];
  url: string;
  outputFile: string;
  depth: number;
}

export interface BuildDiagnostic {
  severity: "error" | "warning";
  code: string;
  message: string;
  pageId?: string;
  pageTitle?: string;
  sourceFile?: string;
  line?: number;
  column?: number;
}

export type BuildResultStatus =
  "success" | "completed_with_warnings" | "failed";

export type BuildAttemptStatus =
  "running" | "success" | "completed_with_warnings" | "failed";

export interface SuccessfulBuildInfo {
  builtAt: string;
  durationMs: number;
  pageCount: number;
  assetCount: number;
  sizeBytes: number;
  warnings: BuildDiagnostic[];
  sourceHash: string;
}

export interface BuildAttemptInfo {
  status: BuildAttemptStatus;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  errors?: BuildDiagnostic[];
  warnings?: BuildDiagnostic[];
}

/** Persisted build metadata (schemaVersion 1). */
export interface BuildMetadataDocument {
  schemaVersion: 1;
  projectSlug: string;
  projectTitle: string;
  builderVersion: number;
  outputDirectory: string;
  lastSuccessfulBuild: SuccessfulBuildInfo | null;
  lastBuildAttempt: BuildAttemptInfo | null;
}

export interface BuildResult {
  projectSlug: string;
  projectTitle: string;
  status: BuildResultStatus;
  pageCount: number;
  assetCount: number;
  durationMs: number;
  outputDirectory: string;
  warnings: BuildDiagnostic[];
  errors: BuildDiagnostic[];
  hasPreviousBuild: boolean;
  finishedAt: string;
  sizeBytes?: number;
  sourceHash?: string;
  freshness?: BuildFreshness;
}

export interface BuildReport extends BuildResult {
  state: BuildStatus;
  schemaVersion?: 1;
  builderVersion?: number;
  buildAvailable: boolean;
  freshness: BuildFreshness;
  lastSuccessfulBuild: SuccessfulBuildInfo | null;
  lastBuildAttempt: BuildAttemptInfo | null;
}

export interface BuildSnapshotPage {
  id: string;
  title: string;
  slug: string;
  file: string;
  source: string;
  children?: BuildSnapshotPage[];
}

export interface BuildSnapshotAsset {
  fileName: string;
  relativePath: string;
  absolutePath: string;
}

export interface BuildSnapshot {
  appearance?: Appearance;
  projectSlug: string;
  projectTitle: string;
  pages: BuildSnapshotPage[];
  assets: BuildSnapshotAsset[];
}

export const BUILDER_VERSION = 1;

export const BUILD_DIAGNOSTIC_CODES = {
  INVALID_PROJECT: "INVALID_PROJECT",
  EMPTY_PROJECT: "EMPTY_PROJECT",
  MISSING_DOCUMENT: "MISSING_DOCUMENT",
  MISSING_ASSET: "MISSING_ASSET",
  ROUTE_COLLISION: "ROUTE_COLLISION",
  INVALID_ROUTE: "INVALID_ROUTE",
  BROKEN_INTERNAL_LINK: "BROKEN_INTERNAL_LINK",
  MISSING_ANCHOR: "MISSING_ANCHOR",
  COMPILATION_FAILED: "COMPILATION_FAILED",
  OUTPUT_VALIDATION_FAILED: "OUTPUT_VALIDATION_FAILED",
  BUILD_ALREADY_RUNNING: "BUILD_ALREADY_RUNNING",
  BUILD_WRITE_FAILED: "BUILD_WRITE_FAILED",
  BUILD_INTERRUPTED: "BUILD_INTERRUPTED",
} as const;

export function toBuildDiagnostic(
  diagnostic: Diagnostic,
  context: {
    pageId?: string;
    pageTitle?: string;
    sourceFile?: string;
  } = {},
): BuildDiagnostic {
  return {
    severity: diagnostic.severity,
    code: diagnostic.code,
    message: diagnostic.message,
    ...(context.pageId === undefined ? {} : { pageId: context.pageId }),
    ...(context.pageTitle === undefined
      ? {}
      : { pageTitle: context.pageTitle }),
    ...(context.sourceFile === undefined
      ? {}
      : { sourceFile: context.sourceFile }),
    ...(diagnostic.line === undefined ? {} : { line: diagnostic.line }),
    ...(diagnostic.column === undefined ? {} : { column: diagnostic.column }),
  };
}
