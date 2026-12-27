import { readFile, stat } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AssetService } from "../assets/service.js";
import type { BuilderService } from "../builder/index.js";
import type {
  BuildDiagnostic,
  BuildReport,
  BuildResult,
} from "../builder/types.js";
import type { PreviewService } from "../documents/preview.js";
import type { DocumentService } from "../documents/service.js";
import type { WebsiteExportService } from "../export/index.js";
import type { NavigationService } from "../navigation/service.js";
import type { ProjectStore } from "../projects/store.js";
import { AppError, assertNotSymlink } from "../storage/fs.js";
import { isShortId, isValidProjectSlug } from "../storage/ids.js";
import { requireRevision, revisionOf } from "../storage/revision.js";
import type { ViewerService } from "../viewer/index.js";
import {
  authorize,
  canReadProject,
  createIntegrationAuth,
  type Access,
} from "./auth.js";

export const integrationPrefix = "/api/v1/integration";
const websiteZipPath = "/projects/:projectSlug/export/website/zip";

interface Services {
  projects: ProjectStore;
  documents: DocumentService;
  navigation: NavigationService;
  assets: AssetService;
  preview: PreviewService;
  viewer: ViewerService;
  builder: BuilderService;
  websiteExport: WebsiteExportService;
  maxAssetBytes: number;
}

const projectSlug = z.string().refine(isValidProjectSlug);
const pageId = z.string().refine(isShortId);
const revision = z.string().min(1).max(128);
const title = z.string().trim().min(1).max(200);
const assetId = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[^/\\]+$/u)
  .refine((value) => value !== "." && value !== "..");
const source = z
  .string()
  .max(1024 * 1024)
  .refine((value) => Buffer.byteLength(value) <= 1024 * 1024);
const project = { projectSlug };
const document = { projectSlug, pageId };
const asset = { projectSlug, assetId };
type Grant = ReturnType<ReturnType<typeof createIntegrationAuth>>;
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

function operation<const T extends z.ZodRawShape>(
  name: string,
  description: string,
  method: Method,
  path: string,
  access: Access,
  shape: T,
  run: (
    input: z.infer<z.ZodObject<T>>,
    services: Services,
    grant: Grant,
  ) => unknown,
  status = 200,
) {
  const schema = z.strictObject(shape);
  return {
    name,
    description,
    method,
    path,
    access,
    schema,
    status,
    execute: (input: unknown, services: Services, grant: Grant) => {
      const result = schema.safeParse(input);
      if (!result.success) {
        throw new AppError(
          400,
          "INVALID_INPUT",
          "Integration input did not match the operation schema",
        );
      }
      return run(result.data, services, grant);
    },
  };
}

function withRevision<T extends object>(record: T): T & { revision: string } {
  return { ...record, revision: revisionOf(record) };
}

function publicDiagnostic(diagnostic: BuildDiagnostic): BuildDiagnostic {
  return diagnostic.code === "BUILD_WRITE_FAILED" ||
    diagnostic.code === "COMPILATION_FAILED"
    ? {
        ...diagnostic,
        message:
          "The server could not complete this build step. Check the server logs.",
      }
    : diagnostic;
}

function publicBuild(result: BuildResult | BuildReport) {
  const isReport = "lastBuildAttempt" in result;
  const available = isReport
    ? result.buildAvailable
    : result.status === "success" ||
      result.status === "completed_with_warnings";
  const response = {
    projectSlug: result.projectSlug,
    projectTitle: result.projectTitle,
    status: result.status,
    pageCount: result.pageCount,
    assetCount: result.assetCount,
    durationMs: result.durationMs,
    errors: result.errors.map(publicDiagnostic),
    warnings: result.warnings.map(publicDiagnostic),
    hasPreviousBuild: result.hasPreviousBuild,
    finishedAt: result.finishedAt,
    sizeBytes: result.sizeBytes,
    sourceHash: result.sourceHash,
    freshness: result.freshness,
    download: available
      ? {
          path:
            integrationPrefix +
            websiteZipPath.replace(
              ":projectSlug",
              encodeURIComponent(result.projectSlug),
            ),
          fileName: `${result.projectSlug}-website.zip`,
          contentType: "application/zip",
        }
      : null,
  };
  if (!isReport) return response;
  const attempt = result.lastBuildAttempt;
  const successful = result.lastSuccessfulBuild;
  return {
    ...response,
    state: result.state,
    buildAvailable: result.buildAvailable,
    lastBuildAttempt:
      attempt === null
        ? null
        : {
            ...attempt,
            errors: attempt.errors?.map(publicDiagnostic),
            warnings: attempt.warnings?.map(publicDiagnostic),
          },
    lastSuccessfulBuild:
      successful === null
        ? null
        : {
            ...successful,
            warnings: successful.warnings.map(publicDiagnostic),
          },
  };
}

export const operations = [
  operation(
    "list_projects",
    "List projects visible to this token",
    "GET",
    "/projects",
    "read",
    {},
    async (_, s, grant) => ({
      items: (await s.projects.listProjects()).filter(({ slug }) =>
        canReadProject(grant, slug),
      ),
    }),
  ),
  operation(
    "get_project",
    "Read project metadata and revision",
    "GET",
    "/projects/:projectSlug",
    "read",
    project,
    async (p, s) => withRevision(await s.projects.readProject(p.projectSlug)),
  ),
  operation(
    "create_project",
    "Create a documentation project",
    "POST",
    "/projects",
    "admin",
    { title, slug: projectSlug },
    async (p, s) => withRevision(await s.projects.createProject(p)),
    201,
  ),
  operation(
    "rename_project",
    "Change a project title without changing its slug",
    "PATCH",
    "/projects/:projectSlug",
    "write",
    { ...project, title, baseRevision: revision },
    async (p, s) =>
      withRevision(
        await s.projects.updateProjectRecord(
          p.projectSlug,
          { title: p.title },
          (current) => {
            requireRevision(revisionOf(current), p.baseRevision);
          },
        ),
      ),
  ),
  operation(
    "get_navigation",
    "Read the navigation tree and its revision",
    "GET",
    "/projects/:projectSlug/navigation",
    "read",
    project,
    async (p, s) => {
      const result = await s.navigation.getNavigation(p.projectSlug);
      return { ...result, revision: revisionOf(result.navigation) };
    },
  ),
  operation(
    "move_page",
    "Move a page within the project navigation",
    "PATCH",
    "/projects/:projectSlug/navigation/:pageId",
    "write",
    {
      ...document,
      parentId: pageId.nullable(),
      index: z.int().nonnegative(),
      baseRevision: revision,
    },
    (p, s) => s.navigation.movePage(p.projectSlug, p),
  ),
  operation(
    "create_page",
    "Create a page in the project navigation",
    "POST",
    "/projects/:projectSlug/pages",
    "write",
    {
      ...project,
      title,
      parentId: pageId.nullable(),
      index: z.int().nonnegative().optional(),
      baseRevision: revision,
    },
    (p, s) => s.documents.createDocument(p.projectSlug, p),
    201,
  ),
  operation(
    "get_page",
    "Read saved Markdown and its revision",
    "GET",
    "/projects/:projectSlug/pages/:pageId",
    "read",
    document,
    (p, s) => s.documents.getDocument(p.projectSlug, p.pageId),
  ),
  operation(
    "update_page",
    "Replace saved Markdown using its current revision",
    "PUT",
    "/projects/:projectSlug/pages/:pageId",
    "write",
    { ...document, content: source, baseRevision: revision },
    (p, s) => s.documents.updateDocument(p.projectSlug, p.pageId, p),
  ),
  operation(
    "update_page_metadata",
    "Update the page title or URL slug using the navigation revision",
    "PATCH",
    "/projects/:projectSlug/pages/:pageId",
    "write",
    {
      ...document,
      title: title.optional(),
      slug: title.optional(),
      baseRevision: revision,
    },
    (p, s) => {
      if (p.title === undefined && p.slug === undefined)
        throw new AppError(400, "INVALID_INPUT", "A title or slug is required");
      return s.documents.patchDocument(p.projectSlug, p.pageId, p);
    },
  ),
  operation(
    "delete_page",
    "Delete a leaf page using its content and navigation revisions",
    "DELETE",
    "/projects/:projectSlug/pages/:pageId",
    "write",
    { ...document, baseRevision: revision, navigationRevision: revision },
    (p, s) => s.documents.deleteDocument(p.projectSlug, p.pageId, p),
  ),
  operation(
    "list_assets",
    "List project image assets",
    "GET",
    "/projects/:projectSlug/assets",
    "read",
    project,
    async (p, s) => ({ items: await s.assets.listAssets(p.projectSlug) }),
  ),
  operation(
    "get_asset",
    "Read an image asset as base64",
    "GET",
    "/projects/:projectSlug/assets/:assetId",
    "read",
    asset,
    async (p, s) => {
      const file = await s.assets.getAsset(p.projectSlug, p.assetId);
      await assertNotSymlink(file.path);
      if ((await stat(file.path)).size > s.maxAssetBytes)
        throw new AppError(
          413,
          "ASSET_TOO_LARGE",
          "Asset exceeds the integration size limit",
        );
      const content = await readFile(file.path);
      if (content.length > s.maxAssetBytes)
        throw new AppError(
          413,
          "ASSET_TOO_LARGE",
          "Asset exceeds the integration size limit",
        );
      return {
        mediaType: file.mediaType,
        contentBase64: content.toString("base64"),
      };
    },
  ),
  operation(
    "upload_asset",
    "Upload a base64 encoded image",
    "POST",
    "/projects/:projectSlug/assets",
    "write",
    {
      ...project,
      fileName: assetId,
      contentBase64: z.base64(),
      documentId: pageId.optional(),
    },
    (p, s) => {
      if (p.contentBase64.length > Math.ceil(s.maxAssetBytes / 3) * 4)
        throw new AppError(
          413,
          "ASSET_TOO_LARGE",
          "Asset exceeds the integration size limit",
        );
      const content = Buffer.from(p.contentBase64, "base64");
      if (content.length > s.maxAssetBytes)
        throw new AppError(
          413,
          "ASSET_TOO_LARGE",
          "Asset exceeds the integration size limit",
        );
      return s.assets.uploadAsset(p.projectSlug, {
        fileName: p.fileName,
        content,
        ...(p.documentId === undefined ? {} : { documentId: p.documentId }),
      });
    },
    201,
  ),
  operation(
    "delete_asset",
    "Delete an unreferenced image asset",
    "DELETE",
    "/projects/:projectSlug/assets/:assetId",
    "write",
    asset,
    (p, s) => s.assets.deleteAsset(p.projectSlug, p.assetId, false),
  ),
  operation(
    "search_documentation",
    "Search saved page metadata and headings in a project",
    "GET",
    "/projects/:projectSlug/search",
    "read",
    { ...project, query: z.string().trim().min(1).max(200) },
    async (p, s) => {
      const index = await s.viewer.getSearchIndex(p.projectSlug);
      const terms = p.query.toLowerCase().split(/\s+/u);
      const matches = (value: string) =>
        terms.every((term) => value.toLowerCase().includes(term));
      const items = index.entries.flatMap((entry) => {
        const headings = entry.headings.filter(({ title }) => matches(title));
        return headings.length ||
          matches(`${entry.title} ${entry.slug} ${entry.breadcrumbs}`)
          ? [{ ...entry, headings }]
          : [];
      });
      return { items: items.slice(0, 50), truncated: items.length > 50 };
    },
  ),
  operation(
    "validate_page",
    "Validate draft Markdown in an existing page context without saving",
    "POST",
    "/projects/:projectSlug/pages/:pageId/validate",
    "read",
    { ...document, source: source.optional() },
    async (p, s) => {
      const source =
        p.source ??
        (await s.documents.getDocument(p.projectSlug, p.pageId)).content;
      const { diagnostics } = await s.preview.previewDocument(p.projectSlug, {
        pageId: p.pageId,
        source,
      });
      return {
        valid: diagnostics.every(({ severity }) => severity !== "error"),
        diagnostics,
      };
    },
  ),
  operation(
    "get_build_status",
    "Read the last static build status and its authenticated ZIP download path",
    "GET",
    "/projects/:projectSlug/build",
    "read",
    project,
    async (p, s) => publicBuild(await s.builder.getBuildStatus(p.projectSlug)),
  ),
  operation(
    "build_site",
    "Build the saved project as a static site and return its authenticated ZIP download path",
    "POST",
    "/projects/:projectSlug/build",
    "write",
    project,
    async (p, s) => {
      await s.projects.readProject(p.projectSlug);
      return publicBuild(await s.builder.buildProject(p.projectSlug));
    },
  ),
];

export function splitOperationPath(path: string): string[] {
  return Array.from(path.matchAll(/:\w+/gu), (match) => match[0].slice(1));
}

function openApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  const errorResponse = {
    description: "Lorendoc error",
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/Error" },
      },
    },
  };
  for (const op of operations) {
    const pathNames = splitOperationPath(op.path);
    const path = op.path.replace(/:(\w+)/gu, "{$1}");
    const spec = z.toJSONSchema(op.schema);
    const usesQuery = op.method === "GET" || op.method === "DELETE";
    const parameters = Object.entries(spec.properties ?? {}).flatMap(
      ([name, schema]) => {
        const isPath = pathNames.includes(name);
        return isPath || usesQuery
          ? [
              {
                name,
                in: isPath ? "path" : "query",
                required: isPath || spec.required?.includes(name) === true,
                schema,
              },
            ]
          : [];
      },
    );
    const body = Object.fromEntries(
      Object.entries(spec.properties ?? {}).filter(
        ([name]) => !pathNames.includes(name),
      ),
    );
    const hasBody = !usesQuery && Object.keys(body).length > 0;
    const describesBuild =
      op.name === "build_site" || op.name === "get_build_status";
    (paths[path] ??= {})[op.method.toLowerCase()] = {
      operationId: op.name,
      summary: op.description,
      parameters,
      "x-lorendoc-access": op.access,
      ...(hasBody
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: body,
                    additionalProperties: false,
                    required:
                      spec.required?.filter((name) => name in body) ?? [],
                  },
                },
              },
            },
          }
        : {}),
      responses: {
        [op.status]: {
          description: "Successful operation",
          content: {
            "application/json": {
              schema: {
                type: "object",
                ...(describesBuild
                  ? {
                      required: ["download"],
                      properties: {
                        download: {
                          oneOf: [
                            { type: "null" },
                            {
                              type: "object",
                              required: ["path", "fileName", "contentType"],
                              properties: {
                                path: {
                                  type: "string",
                                  description:
                                    "Origin-relative path for a bearer-authenticated download",
                                },
                                fileName: { type: "string" },
                                contentType: { const: "application/zip" },
                              },
                            },
                          ],
                        },
                      },
                    }
                  : {}),
              },
            },
          },
        },
        default: errorResponse,
      },
    };
  }
  paths[websiteZipPath.replace(":projectSlug", "{projectSlug}")] = {
    get: {
      operationId: "download_website_zip",
      summary: "Download the last successful static build as a ZIP archive",
      parameters: [
        {
          name: "projectSlug",
          in: "path",
          required: true,
          schema: { type: "string" },
        },
      ],
      "x-lorendoc-access": "read",
      responses: {
        200: {
          description: "Website ZIP attachment",
          headers: { "Content-Disposition": { schema: { type: "string" } } },
          content: {
            "application/zip": { schema: { type: "string", format: "binary" } },
          },
        },
        default: errorResponse,
      },
    },
  };
  return {
    openapi: "3.1.0",
    info: { title: "Lorendoc Integration API", version: "1" },
    servers: [{ url: integrationPrefix }],
    paths,
    security: [{ bearerAuth: [] }],
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
      schemas: {
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message", "requestId"],
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                requestId: { type: "string" },
                details: {},
              },
            },
          },
        },
      },
    },
  };
}

export function registerIntegrationRoutes(
  app: FastifyInstance,
  services: Services,
  configuration: string,
): void {
  const authenticate = createIntegrationAuth(configuration);
  const specification = openApi();
  const grants = new WeakMap<object, Grant>();
  app.addHook("onRequest", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    let grant: Grant;
    try {
      grant = authenticate(request.headers.authorization);
    } catch (error) {
      reply.header("WWW-Authenticate", "Bearer");
      throw error;
    }
    const params = request.params as Record<string, string> | undefined;
    const access = (
      request.routeOptions.config as { integrationAccess?: Access }
    ).integrationAccess;
    authorize(grant, access ?? "read", params?.projectSlug);
    grants.set(request, grant);
  });
  app.get("/openapi.json", () => specification);
  app.get<{ Params: { projectSlug: string } }>(
    websiteZipPath,
    async (request, reply) => {
      const { projectSlug } = request.params;
      if (!isValidProjectSlug(projectSlug)) {
        throw new AppError(400, "INVALID_INPUT", "Invalid project slug");
      }
      const result = await services.websiteExport.streamWebsiteZip(projectSlug);
      return reply
        .header(
          "Content-Disposition",
          `attachment; filename="${result.fileName}"`,
        )
        .type("application/zip")
        .send(result.stream);
    },
  );
  for (const op of operations) {
    const pathNames = splitOperationPath(op.path);
    app.route({
      method: op.method,
      url: op.path,
      config: { integrationAccess: op.access },
      bodyLimit:
        op.name === "upload_asset"
          ? Math.ceil(services.maxAssetBytes / 3) * 4 + 4096
          : 6 * 1024 * 1024 + 4096,
      handler: async (request, reply) => {
        const input =
          op.method === "GET" || op.method === "DELETE"
            ? request.query
            : request.body;
        if (
          input !== undefined &&
          (input === null ||
            typeof input !== "object" ||
            Array.isArray(input) ||
            pathNames.some((name) => Object.hasOwn(input, name)))
        ) {
          throw new AppError(
            400,
            "INVALID_INPUT",
            "Expected an object with no duplicate path parameters",
          );
        }
        const payload = { ...(input as object), ...(request.params as object) };
        const grant = grants.get(request);
        if (grant === undefined)
          throw new Error("Missing integration authorization context");
        const result = await op.execute(payload, services, grant);
        return reply.code(op.status).send(result);
      },
    });
  }
}
