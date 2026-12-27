import { readFile } from "node:fs/promises";

import fastifyMultipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";

import { AssetService } from "../assets/service.js";
import { BuilderService } from "../builder/index.js";
import { registerBuilderRoutes } from "../builder/routes.js";
import { resolveExportRoot } from "../config.js";
import { PreviewService } from "../documents/preview.js";
import { DocumentService } from "../documents/service.js";
import { ProjectExportService, WebsiteExportService } from "../export/index.js";
import { ProjectImportService } from "../import/index.js";
import {
  integrationPrefix,
  registerIntegrationRoutes,
} from "../integration/routes.js";
import { NavigationService } from "../navigation/service.js";
import { ProjectStore } from "../projects/store.js";
import { AppError, assertNotSymlink } from "../storage/fs.js";
import { ViewerService } from "../viewer/index.js";

function parseString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function parseNullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseNumber(value: unknown): number | undefined {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return undefined;
  }

  return value;
}

function parseBoolean(value: unknown): boolean {
  return value === true;
}

export async function registerEditorRoutes(
  app: FastifyInstance,
  options: {
    dataRoot: string;
    integrationGrants?: string | undefined;
    exportRoot?: string | undefined;
    maxAssetBytes: number;
    maxImportBytes: number;
    maxImportUncompressedBytes: number;
    maxImportFiles: number;
    maxImportFileBytes: number;
    importTtlMs: number;
  },
): Promise<void> {
  const exportRoot = resolveExportRoot(options.dataRoot, options.exportRoot);
  const projectStore = new ProjectStore(options.dataRoot, app.log, exportRoot);
  const documentService = new DocumentService(projectStore, app.log);
  const navigationService = new NavigationService(projectStore, app.log);
  const assetService = new AssetService(projectStore, documentService, app.log);
  const previewService = new PreviewService(projectStore, app.log);
  const viewerService = new ViewerService(projectStore, app.log);
  const builderService = new BuilderService(
    projectStore,
    options.dataRoot,
    app.log,
  );
  const websiteExport = new WebsiteExportService(
    projectStore,
    options.dataRoot,
    exportRoot,
    app.log,
  );
  const projectExport = new ProjectExportService(
    projectStore,
    options.dataRoot,
    app.log,
  );
  app.addHook("onClose", async () => {
    await projectExport.waitForCleanup();
  });
  const projectImport = new ProjectImportService(
    projectStore,
    options.dataRoot,
    {
      maxUploadBytes: options.maxImportBytes,
      maxUncompressedBytes: options.maxImportUncompressedBytes,
      maxFiles: options.maxImportFiles,
      maxFileBytes: options.maxImportFileBytes,
      maxPathLength: 240,
    },
    options.importTtlMs,
    app.log,
  );

  projectStore.setBusyChecker(
    (projectSlug) =>
      builderService.isBuildRunning(projectSlug) ||
      websiteExport.isExportRunning(projectSlug),
  );

  await projectStore.initialize();
  await builderService.initialize();
  await projectImport.cleanupStaleTemps();

  registerBuilderRoutes(app, {
    dataRoot: options.dataRoot,
    projects: projectStore,
    builder: builderService,
  });

  const grants = options.integrationGrants;
  if (grants !== undefined) {
    await app.register(
      (integration) =>
        Promise.resolve().then(() => {
          registerIntegrationRoutes(
            integration,
            {
              projects: projectStore,
              documents: documentService,
              navigation: navigationService,
              assets: assetService,
              preview: previewService,
              viewer: viewerService,
              builder: builderService,
              websiteExport,
              maxAssetBytes: options.maxAssetBytes,
            },
            grants,
          );
        }),
      { prefix: integrationPrefix },
    );
  }

  // Multipart limit covers imports; asset uploads still enforce maxAssetBytes in AssetService.
  await app.register(fastifyMultipart, {
    limits: {
      fileSize: Math.max(options.maxAssetBytes, options.maxImportBytes),
      files: 1,
    },
  });

  app.get(
    "/api/v1/projects/:projectSlug/export/website/zip",
    async (request, reply) => {
      const { projectSlug } = request.params as { projectSlug: string };
      const result = await websiteExport.streamWebsiteZip(projectSlug);
      reply.header(
        "Content-Disposition",
        `attachment; filename="${result.fileName}"`,
      );
      return reply.type("application/zip").send(result.stream);
    },
  );

  app.post(
    "/api/v1/projects/:projectSlug/export/website/folder",
    async (request) => {
      const { projectSlug } = request.params as { projectSlug: string };
      const body = request.body as { replace?: boolean } | undefined;
      return websiteExport.exportWebsiteFolder(
        projectSlug,
        body?.replace === true,
      );
    },
  );

  app.get(
    "/api/v1/projects/:projectSlug/export/project",
    async (request, reply) => {
      const { projectSlug } = request.params as { projectSlug: string };
      const result = await projectExport.streamProjectZip(projectSlug);
      reply.header(
        "Content-Disposition",
        `attachment; filename="${result.fileName}"`,
      );
      return reply.type("application/zip").send(result.stream);
    },
  );

  app.post(
    "/api/v1/projects/import/validate",
    {
      bodyLimit: options.maxImportBytes + 1024 * 1024,
    },
    async (request) => {
      const file = await request.file();
      if (file === undefined) {
        throw new AppError(400, "MISSING_FILE", "A ZIP archive is required");
      }
      const filename = file.filename || "project.zip";
      if (!filename.toLowerCase().endsWith(".zip")) {
        throw new AppError(
          400,
          "INVALID_ARCHIVE",
          "Only ZIP archives can be imported",
        );
      }
      return projectImport.validateUpload({
        filename,
        stream: file.file,
      });
    },
  );

  app.post("/api/v1/projects/import", async (request, reply) => {
    const body = request.body as
      { importId?: string; title?: string; slug?: string } | undefined;
    const project = await projectImport.commitImport({
      importId: parseString(body?.importId),
      title: parseString(body?.title),
      slug: parseString(body?.slug),
    });
    return reply.status(201).send(project);
  });

  app.get("/api/v1/projects", async () => ({
    items: await projectStore.listProjects(),
  }));

  app.post("/api/v1/projects", async (request, reply) => {
    const body = request.body as { title?: string; slug?: string } | undefined;
    const project = await projectStore.createProject({
      title: parseString(body?.title),
      ...(body?.slug === undefined ? {} : { slug: parseString(body.slug) }),
    });

    return reply.status(201).send(project);
  });

  app.get("/api/v1/projects/:projectSlug", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    return projectStore.readProject(projectSlug);
  });

  app.patch("/api/v1/projects/:projectSlug", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    const body = request.body as { title?: string; slug?: string } | undefined;
    return projectStore.updateProjectRecord(projectSlug, {
      title: parseString(body?.title),
      ...(body?.slug === undefined ? {} : { slug: parseString(body.slug) }),
    });
  });

  app.put("/api/v1/projects/:projectSlug/appearance", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    return projectStore.updateAppearance(projectSlug, request.body);
  });

  app.delete("/api/v1/projects/:projectSlug", async (request, reply) => {
    const { projectSlug } = request.params as { projectSlug: string };
    await projectStore.deleteProject(projectSlug);
    return reply.status(204).send();
  });

  app.get("/api/v1/projects/:projectSlug/navigation", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    const project = await projectStore.readProject(projectSlug);
    const result = await navigationService.getNavigation(projectSlug);

    return {
      project,
      navigation: {
        schemaVersion: 1,
        items: result.items,
      },
      diagnostics: result.diagnostics,
    };
  });

  app.patch(
    "/api/v1/projects/:projectSlug/navigation/nodes/:nodeId",
    async (request) => {
      const { projectSlug, nodeId } = request.params as {
        projectSlug: string;
        nodeId: string;
      };
      const body = request.body as
        | {
            action?: string;
            title?: string;
            parentId?: string | null;
            index?: number;
          }
        | undefined;

      switch (body?.action) {
        case "rename":
          return navigationService.renamePage(
            projectSlug,
            nodeId,
            parseString(body.title),
          );
        case "move":
          return navigationService.movePage(projectSlug, {
            pageId: nodeId,
            parentId: parseNullableString(body.parentId),
            index: parseNumber(body.index) ?? 0,
          });
        default:
          throw new AppError(
            400,
            "INVALID_NAVIGATION_ACTION",
            "Unsupported navigation action",
          );
      }
    },
  );

  app.post(
    "/api/v1/projects/:projectSlug/documents",
    async (request, reply) => {
      const { projectSlug } = request.params as { projectSlug: string };
      const body = request.body as
        | {
            title?: string;
            parentId?: string | null;
            index?: number;
          }
        | undefined;

      const document = await documentService.createDocument(projectSlug, {
        parentId: parseNullableString(body?.parentId),
        title: parseString(body?.title),
        ...(parseNumber(body?.index) === undefined
          ? {}
          : { index: parseNumber(body?.index) }),
      });

      return reply.status(201).send(document);
    },
  );

  app.get(
    "/api/v1/projects/:projectSlug/documents/:documentId",
    async (request) => {
      const { projectSlug, documentId } = request.params as {
        projectSlug: string;
        documentId: string;
      };

      return documentService.getDocument(projectSlug, documentId);
    },
  );

  app.put(
    "/api/v1/projects/:projectSlug/documents/:documentId",
    async (request) => {
      const { projectSlug, documentId } = request.params as {
        projectSlug: string;
        documentId: string;
      };
      const body = request.body as
        | {
            content?: string;
            baseRevision?: string;
          }
        | undefined;

      return documentService.updateDocument(projectSlug, documentId, {
        content: parseString(body?.content),
        baseRevision: parseString(body?.baseRevision),
      });
    },
  );

  app.patch(
    "/api/v1/projects/:projectSlug/documents/:documentId",
    async (request) => {
      const { projectSlug, documentId } = request.params as {
        projectSlug: string;
        documentId: string;
      };
      const body = request.body as
        | {
            title?: string;
            slug?: string;
          }
        | undefined;

      return documentService.patchDocument(projectSlug, documentId, {
        title: body?.title,
        slug: body?.slug,
      });
    },
  );

  app.delete(
    "/api/v1/projects/:projectSlug/documents/:documentId",
    async (request) => {
      const { projectSlug, documentId } = request.params as {
        projectSlug: string;
        documentId: string;
      };

      return documentService.deleteDocument(projectSlug, documentId);
    },
  );

  app.get(
    "/api/v1/projects/:projectSlug/documents/:documentId/delete-preview",
    async (request) => {
      const { projectSlug, documentId } = request.params as {
        projectSlug: string;
        documentId: string;
      };
      return documentService.previewDelete(projectSlug, documentId);
    },
  );

  app.post("/api/v1/projects/:projectSlug/preview", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    const body = request.body as
      | {
          pageId?: string;
          source?: string;
        }
      | undefined;

    return previewService.previewDocument(projectSlug, {
      pageId: parseString(body?.pageId),
      source: parseString(body?.source),
    });
  });

  app.get("/api/v1/projects/:projectSlug/viewer", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    const query = request.query as { path?: string } | undefined;
    return viewerService.getPage(projectSlug, query?.path);
  });

  app.get(
    "/api/v1/projects/:projectSlug/viewer/search-index",
    async (request) => {
      const { projectSlug } = request.params as { projectSlug: string };
      return viewerService.getSearchIndex(projectSlug);
    },
  );

  app.post(
    "/api/v1/projects/:projectSlug/documents/:documentId/duplicate",
    async (request, reply) => {
      const { projectSlug, documentId } = request.params as {
        projectSlug: string;
        documentId: string;
      };
      const body = request.body as
        | {
            parentId?: string | null;
            index?: number;
            includeChildren?: boolean;
          }
        | undefined;

      const document = await documentService.duplicateDocument(
        projectSlug,
        documentId,
        {
          parentId: parseNullableString(body?.parentId),
          includeChildren: parseBoolean(body?.includeChildren),
          ...(parseNumber(body?.index) === undefined
            ? {}
            : { index: parseNumber(body?.index) }),
        },
      );

      return reply.status(201).send(document);
    },
  );

  app.get("/api/v1/projects/:projectSlug/assets", async (request) => {
    const { projectSlug } = request.params as { projectSlug: string };
    return {
      items: await assetService.listAssets(projectSlug),
    };
  });

  app.post("/api/v1/projects/:projectSlug/assets", async (request, reply) => {
    const { projectSlug } = request.params as { projectSlug: string };
    const file = await request.file();
    if (file === undefined) {
      throw new AppError(400, "MISSING_FILE", "A file upload is required");
    }

    const fields = file.fields as Record<string, { value?: string }>;
    const uploaded = await assetService.uploadAsset(projectSlug, {
      fileName: file.filename,
      content: await file.toBuffer(),
      ...(fields.documentId?.value === undefined
        ? {}
        : { documentId: fields.documentId.value }),
    });

    return reply.status(201).send(uploaded);
  });

  app.get(
    "/api/v1/projects/:projectSlug/assets/:assetId/file",
    async (request, reply) => {
      const { projectSlug, assetId } = request.params as {
        projectSlug: string;
        assetId: string;
      };
      const asset = await assetService.getAsset(projectSlug, assetId);
      await assertNotSymlink(asset.path);
      const content = await readFile(asset.path);

      return reply.type(asset.mediaType).send(content);
    },
  );

  app.delete(
    "/api/v1/projects/:projectSlug/assets/:assetId",
    async (request) => {
      const { projectSlug, assetId } = request.params as {
        projectSlug: string;
        assetId: string;
      };
      const query = request.query as { force?: boolean } | undefined;

      return assetService.deleteAsset(
        projectSlug,
        assetId,
        parseBoolean(query?.force),
      );
    },
  );
}
