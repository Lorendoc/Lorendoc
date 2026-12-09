import { readFile } from "node:fs/promises";

import fastifyMultipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";

import { AssetService } from "../assets/service.js";
import { BuilderService } from "../builder/index.js";
import { registerBuilderRoutes } from "../builder/routes.js";
import { PreviewService } from "../documents/preview.js";
import { DocumentService } from "../documents/service.js";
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
    maxAssetBytes: number;
  },
): Promise<void> {
  const projectStore = new ProjectStore(options.dataRoot, app.log);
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

  await projectStore.initialize();
  registerBuilderRoutes(app, {
    dataRoot: options.dataRoot,
    projects: projectStore,
    builder: builderService,
  });

  await app.register(fastifyMultipart, {
    limits: {
      fileSize: options.maxAssetBytes,
      files: 1,
    },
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

      return documentService.patchDocument(projectSlug, documentId, body ?? {});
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
