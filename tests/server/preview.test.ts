import { linkOutsideAsset } from "./linkOutsideAsset.js";
/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import type { LightMyRequestResponse } from "fastify";

import { buildApp } from "../../src/service/app.js";
import type {
  DocumentPayload,
  PreviewDocument,
  ProjectRecord,
} from "../../src/web/types.js";

const openApps: ReturnType<typeof buildApp>[] = [];
const temporaryRoots: string[] = [];

function json<T>(response: LightMyRequestResponse): T {
  return response.json() as T;
}

function createDataRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "lorendoc-preview-"));
  temporaryRoots.push(root);
  return root;
}

function openApp(dataRoot = createDataRoot()): ReturnType<typeof buildApp> {
  const app = buildApp({ dataRoot });
  openApps.push(app);
  return app;
}

function pngBuffer(): Buffer {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00,
  ]);
}

function createMultipartBody(
  fileName: string,
  content: Buffer,
): {
  body: Buffer;
  boundary: string;
} {
  const boundary = "----lorendoc-preview-boundary";
  const chunks = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ];
  return { boundary, body: Buffer.concat(chunks) };
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
  temporaryRoots.splice(0).forEach((root) => {
    rmSync(root, { force: true, recursive: true });
  });
});

describe("markdown preview API", () => {
  it("compiles unsaved source without writing the document", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Docs", slug: "docs" },
      }),
    );
    const document = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Guide", parentId: null },
      }),
    );

    const savedPath = join(
      dataRoot,
      "projects",
      project.slug,
      "content",
      document.file,
    );
    const before = readFileSync(savedPath, "utf8");

    const preview = json<PreviewDocument>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/preview`,
        payload: {
          pageId: document.id,
          source: "# Unsaved Draft\n\n:::tip[Draft]\nHello preview.\n:::",
        },
      }),
    );

    expect(preview.html).toContain('<h1 id="unsaved-draft">Unsaved Draft</h1>');
    expect(preview.headings[0]?.id).toBe("unsaved-draft");
    expect(preview.plainText).toContain("Hello preview.");
    expect(preview.html).toContain("ld-callout ld-callout-tip");
    expect(preview.html).not.toContain(":::tip");
    expect(readFileSync(savedPath, "utf8")).toBe(before);
  });

  it("resolves assets and rejects foreign page ids", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Docs", slug: "docs" },
      }),
    );
    const other = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Other", slug: "other" },
      }),
    );
    const document = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Guide", parentId: null },
      }),
    );
    const foreign = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${other.slug}/documents`,
        payload: { title: "Secret", parentId: null },
      }),
    );

    const upload = createMultipartBody("shot.png", pngBuffer());
    const uploaded = json<{ asset: { id: string } }>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/assets`,
        headers: {
          "content-type": `multipart/form-data; boundary=${upload.boundary}`,
        },
        payload: upload.body,
      }),
    );

    const preview = json<PreviewDocument>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/preview`,
        payload: {
          pageId: document.id,
          source: `![Shot](../assets/images/${uploaded.asset.id})`,
        },
      }),
    );
    expect(preview.html).toContain(
      `/api/v1/projects/${project.slug}/assets/${uploaded.asset.id}/file`,
    );

    const missing = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/preview`,
      payload: {
        pageId: foreign.id,
        source: "# Nope",
      },
    });
    expect(missing.statusCode).toBe(404);
  });

  it("rejects oversized preview bodies", async () => {
    const app = openApp();
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Docs", slug: "docs" },
      }),
    );
    const document = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Guide", parentId: null },
      }),
    );

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/preview`,
      payload: {
        pageId: document.id,
        source: "a".repeat(1_048_576 + 1),
      },
    });

    expect(response.statusCode).toBe(400);
    expect(json<{ error: { code: string } }>(response).error.code).toBe(
      "DOCUMENT_TOO_LARGE",
    );
  });

  it("does not follow symlinked assets", async ({ skip }) => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Docs", slug: "docs" },
      }),
    );
    const document = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Guide", parentId: null },
      }),
    );

    const imagesRoot = join(
      dataRoot,
      "projects",
      project.slug,
      "assets",
      "images",
    );
    if (!linkOutsideAsset(dataRoot, imagesRoot, pngBuffer()))
      skip("This Windows environment does not permit filesystem links");

    const preview = json<PreviewDocument>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/preview`,
        payload: {
          pageId: document.id,
          source: "![Linked](../assets/images/linked.png)",
        },
      }),
    );

    expect(preview.html).toContain('<img src="" alt="Linked">');
    expect(
      preview.diagnostics.some((item) => item.code === "MISSING_ASSET"),
    ).toBe(true);

    const fileResponse = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${project.slug}/assets/linked.png/file`,
    });
    expect(fileResponse.statusCode).toBe(400);
  });
});
