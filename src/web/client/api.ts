import type {
  AssetSummary,
  DeletePreview,
  DocumentPayload,
  NavigationDiagnostic,
  NavigationDocument,
  Page,
  PreviewDocument,
  ProjectRecord,
} from "../types";
import type { ViewerResponse, ViewerSearchIndex } from "../viewer/types";

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
    details?: Record<string, unknown>;
  };
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown> | undefined;

  constructor(
    status: number,
    message: string,
    code = "REQUEST_FAILED",
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const hasBody = init?.body !== undefined && init.body !== null;
  if (hasBody && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
  });

  if (!response.ok) {
    const payload = (await response
      .json()
      .catch(() => ({}))) as ApiErrorPayload;
    throw new ApiError(
      response.status,
      payload.error?.message ?? "Request failed",
      payload.error?.code,
      payload.error?.details,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const response = await requestJson<{ items: ProjectRecord[] }>(
    "/api/v1/projects",
  );
  return response.items;
}

export function createProject(input: {
  title: string;
  slug: string;
}): Promise<ProjectRecord> {
  return requestJson("/api/v1/projects", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function patchProject(
  projectSlug: string,
  input: { title: string; slug?: string },
): Promise<ProjectRecord> {
  return requestJson(`/api/v1/projects/${projectSlug}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteProject(projectSlug: string): Promise<void> {
  return requestJson(`/api/v1/projects/${projectSlug}`, {
    method: "DELETE",
  });
}

export function getNavigation(projectSlug: string): Promise<{
  project: ProjectRecord;
  navigation: NavigationDocument;
  diagnostics?: NavigationDiagnostic[];
}> {
  return requestJson(`/api/v1/projects/${projectSlug}/navigation`);
}

export function renameNode(
  projectId: string,
  nodeId: string,
  title: string,
): Promise<Page> {
  return requestJson(
    `/api/v1/projects/${projectId}/navigation/nodes/${nodeId}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        action: "rename",
        title,
      }),
    },
  );
}

export function moveNode(
  projectId: string,
  nodeId: string,
  input: {
    parentId: string | null;
    index: number;
  },
): Promise<{ navigation: NavigationDocument; items: Page[] }> {
  return requestJson(
    `/api/v1/projects/${projectId}/navigation/nodes/${nodeId}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        action: "move",
        ...input,
      }),
    },
  );
}

export function createDocument(
  projectId: string,
  input: {
    title: string;
    parentId: string | null;
    index?: number;
  },
): Promise<DocumentPayload> {
  return requestJson(`/api/v1/projects/${projectId}/documents`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getDocument(
  projectId: string,
  documentId: string,
): Promise<DocumentPayload> {
  return requestJson(`/api/v1/projects/${projectId}/documents/${documentId}`);
}

export function saveDocument(
  projectId: string,
  documentId: string,
  content: string,
  baseRevision: string,
): Promise<DocumentPayload> {
  return requestJson(`/api/v1/projects/${projectId}/documents/${documentId}`, {
    method: "PUT",
    body: JSON.stringify({
      content,
      baseRevision,
    }),
  });
}

export function patchDocument(
  projectId: string,
  documentId: string,
  input: {
    title?: string;
    slug?: string;
  },
): Promise<Page> {
  return requestJson(`/api/v1/projects/${projectId}/documents/${documentId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function duplicateDocument(
  projectId: string,
  documentId: string,
  input: {
    includeChildren?: boolean;
    parentId?: string | null;
    index?: number;
  } = {},
): Promise<DocumentPayload> {
  return requestJson(
    `/api/v1/projects/${projectId}/documents/${documentId}/duplicate`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function deleteDocument(
  projectId: string,
  documentId: string,
): Promise<{
  deletedIds: string[];
  referencedBy: Array<{ id: string; title: string }>;
}> {
  return requestJson(`/api/v1/projects/${projectId}/documents/${documentId}`, {
    method: "DELETE",
  });
}

export function previewDelete(
  projectId: string,
  documentId: string,
): Promise<DeletePreview> {
  return requestJson(
    `/api/v1/projects/${projectId}/documents/${documentId}/delete-preview`,
  );
}

export function compilePreview(
  projectSlug: string,
  input: { pageId: string; source: string },
  init?: { signal?: AbortSignal },
): Promise<PreviewDocument> {
  return requestJson(`/api/v1/projects/${projectSlug}/preview`, {
    method: "POST",
    body: JSON.stringify(input),
    ...(init?.signal === undefined ? {} : { signal: init.signal }),
  });
}

export async function listAssets(projectId: string): Promise<AssetSummary[]> {
  const response = await requestJson<{ items: AssetSummary[] }>(
    `/api/v1/projects/${projectId}/assets`,
  );
  return response.items;
}

export function getProject(slug: string): Promise<ProjectRecord> {
  return requestJson(`/api/v1/projects/${encodeURIComponent(slug)}`);
}

export function saveAppearance(
  slug: string,
  appearance: NonNullable<ProjectRecord["appearance"]>,
): Promise<ProjectRecord> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(slug)}/appearance`,
    {
      method: "PUT",
      body: JSON.stringify(appearance),
    },
  );
}

export async function uploadAsset(
  projectId: string,
  file: File,
  documentId?: string,
): Promise<{
  asset: AssetSummary;
  markdown?: string;
}> {
  const formData = new FormData();
  formData.append("file", file);
  if (documentId !== undefined) {
    formData.append("documentId", documentId);
  }

  const response = await fetch(`/api/v1/projects/${projectId}/assets`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const payload = (await response
      .json()
      .catch(() => ({}))) as ApiErrorPayload;
    throw new ApiError(
      response.status,
      payload.error?.message ?? "Upload failed",
      payload.error?.code,
      payload.error?.details,
    );
  }

  return (await response.json()) as {
    asset: AssetSummary;
    markdown?: string;
  };
}

export function deleteAsset(
  projectId: string,
  assetId: string,
  force = false,
): Promise<{ usedBy: Array<{ id: string; title: string }> }> {
  return requestJson(
    `/api/v1/projects/${projectId}/assets/${encodeURIComponent(assetId)}?force=${String(force)}`,
    {
      method: "DELETE",
    },
  );
}

export function assetFileUrl(projectId: string, assetId: string): string {
  return `/api/v1/projects/${projectId}/assets/${encodeURIComponent(assetId)}/file`;
}

export function getViewerPage(
  projectSlug: string,
  path = "",
): Promise<ViewerResponse> {
  const query = path.length === 0 ? "" : `?path=${encodeURIComponent(path)}`;
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(projectSlug)}/viewer${query}`,
  );
}

export function getViewerSearchIndex(
  projectSlug: string,
): Promise<ViewerSearchIndex> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(projectSlug)}/viewer/search-index`,
  );
}

export function startProjectBuild(
  projectSlug: string,
): Promise<BuildResultPayload> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(projectSlug)}/build`,
    { method: "POST" },
  );
}

export function getProjectBuild(
  projectSlug: string,
): Promise<BuildReportPayload> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(projectSlug)}/build`,
  );
}

export function buildPreviewUrl(projectSlug: string, path = ""): string {
  const base = `/preview-build/${encodeURIComponent(projectSlug)}/`;
  if (path.length === 0) {
    return base;
  }
  return `${base}${path.replace(/^\//, "")}`;
}

export function websiteZipUrl(projectSlug: string): string {
  return `/api/v1/projects/${encodeURIComponent(projectSlug)}/export/website/zip`;
}

export function projectZipUrl(projectSlug: string): string {
  return `/api/v1/projects/${encodeURIComponent(projectSlug)}/export/project`;
}

export function exportWebsiteFolder(
  projectSlug: string,
  replace = false,
): Promise<{ destination: string; replaced: boolean }> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(projectSlug)}/export/website/folder`,
    {
      method: "POST",
      body: JSON.stringify({ replace }),
    },
  );
}

export async function validateProjectImport(
  file: File,
): Promise<ImportValidatePayload> {
  const body = new FormData();
  body.append("file", file, file.name);
  const response = await fetch("/api/v1/projects/import/validate", {
    method: "POST",
    body,
  });
  if (!response.ok) {
    const payload = (await response
      .json()
      .catch(() => ({}))) as ApiErrorPayload;
    throw new ApiError(
      response.status,
      payload.error?.message ?? "Import validation failed",
      payload.error?.code,
      payload.error?.details,
    );
  }
  return (await response.json()) as ImportValidatePayload;
}

export function commitProjectImport(input: {
  importId: string;
  title: string;
  slug: string;
}): Promise<ProjectRecord> {
  return requestJson("/api/v1/projects/import", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export interface BuildDiagnosticPayload {
  severity: "error" | "warning";
  code: string;
  message: string;
  pageId?: string;
  pageTitle?: string;
  sourceFile?: string;
  line?: number;
  column?: number;
}

export type BuildFreshnessPayload =
  "not_built" | "up_to_date" | "outdated" | "unknown";

export interface SuccessfulBuildPayload {
  builtAt: string;
  durationMs: number;
  pageCount: number;
  assetCount: number;
  sizeBytes: number;
  warnings: BuildDiagnosticPayload[];
  sourceHash: string;
}

export interface BuildAttemptPayload {
  status: "running" | "success" | "completed_with_warnings" | "failed";
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  errors?: BuildDiagnosticPayload[];
  warnings?: BuildDiagnosticPayload[];
}

export interface BuildResultPayload {
  projectSlug: string;
  projectTitle: string;
  status: "success" | "completed_with_warnings" | "failed";
  pageCount: number;
  assetCount: number;
  durationMs: number;
  outputDirectory: string;
  warnings: BuildDiagnosticPayload[];
  errors: BuildDiagnosticPayload[];
  hasPreviousBuild: boolean;
  finishedAt: string;
  sizeBytes?: number;
  sourceHash?: string;
  freshness?: BuildFreshnessPayload;
}

export interface BuildReportPayload extends BuildResultPayload {
  state:
    | "not_built"
    | "building"
    | "completed"
    | "completed_with_warnings"
    | "failed";
  buildAvailable: boolean;
  freshness: BuildFreshnessPayload;
  lastSuccessfulBuild: SuccessfulBuildPayload | null;
  lastBuildAttempt: BuildAttemptPayload | null;
}

export interface ImportValidatePayload {
  importId: string;
  archiveName: string;
  projectName: string;
  suggestedSlug: string;
  pageCount: number;
  assetCount: number;
  valid: true;
}
