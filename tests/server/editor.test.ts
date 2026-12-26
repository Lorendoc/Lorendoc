/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import type { LightMyRequestResponse } from "fastify";

import { buildApp } from "../../src/service/app.js";
import {
  isShortId,
  isValidProjectSlug,
} from "../../src/service/storage/ids.js";
import { resolveInsideRoot } from "../../src/service/storage/fs.js";
import type {
  AssetSummary,
  DocumentPayload,
  NavigationDocument,
  Page,
  ProjectRecord,
} from "../../src/web/types.js";

const openApps: ReturnType<typeof buildApp>[] = [];
const temporaryRoots: string[] = [];

function json<T>(response: LightMyRequestResponse): T {
  return response.json() as T;
}

function createDataRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "lorendoc-data-"));
  temporaryRoots.push(root);
  return root;
}

function openApp(dataRoot = createDataRoot()): ReturnType<typeof buildApp> {
  const app = buildApp({ dataRoot });
  openApps.push(app);
  return app;
}

function pngBuffer(): Buffer {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
}

function textBuffer(): Buffer {
  return Buffer.from("not-an-image", "utf8");
}

it("stores and resets project appearance without changing project identity", async () => {
  const app = openApp();
  const url = "/api/v1/projects/appearance-test";
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Original", slug: "appearance-test" },
      })
    ).statusCode,
  ).toBe(201);
  const update = (payload: object) =>
    app.inject({ method: "PUT", url: url + "/appearance", payload });

  const settings = { title: "Public docs", theme: "dark", outline: false };
  expect((await update(settings)).statusCode).toBe(200);
  expect((await update({ accent: "red" })).statusCode).toBe(400);
  expect((await app.inject(url)).json()).toMatchObject({
    title: "Original",
    slug: "appearance-test",
    appearance: settings,
  });
  expect((await update({})).json()).not.toHaveProperty("appearance");
  expect((await app.inject(url)).json()).not.toHaveProperty("appearance");
});

function createMultipartBody(
  fileName: string,
  content: Buffer,
  extraFields: Record<string, string> = {},
): {
  body: Buffer;
  boundary: string;
} {
  const boundary = "----lorendoc-test-boundary";
  const chunks: Buffer[] = [];

  for (const [name, value] of Object.entries(extraFields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    ),
  );
  chunks.push(content);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));

  return {
    boundary,
    body: Buffer.concat(chunks),
  };
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
  temporaryRoots.splice(0).forEach((root) => {
    rmSync(root, { force: true, recursive: true });
  });
});

describe("editor workspace API", () => {
  it("creates projects and nested pages and preserves navigation after restart", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    const projectResponse = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { title: "Docs", slug: "docs" },
    });
    expect(projectResponse.statusCode).toBe(201);
    const project = json<ProjectRecord>(projectResponse);
    expect(isValidProjectSlug(project.slug)).toBe(true);

    const parent = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Guide", parentId: null },
      }),
    );
    expect(isShortId(parent.id)).toBe(true);
    expect(parent.file).toBe("guide.md");

    const child = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Setup", parentId: parent.id },
      }),
    );
    expect(child.file).toBe("setup.md");

    await app.close();
    openApps.pop();

    const restarted = openApp(dataRoot);
    const navigation = json<{
      project: ProjectRecord;
      navigation: NavigationDocument;
    }>(
      await restarted.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );

    expect(navigation.project.slug).toBe(project.slug);
    expect(navigation.navigation.items[0]?.children?.[0]?.id).toBe(child.id);
  });

  it("saves documents with revision conflicts and isolates projects", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    const first = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "One", slug: "one" },
      }),
    );
    const second = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Two", slug: "two" },
      }),
    );

    const document = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${first.slug}/documents`,
        payload: { title: "Page", parentId: null },
      }),
    );

    const saved = json<DocumentPayload>(
      await app.inject({
        method: "PUT",
        url: `/api/v1/projects/${first.slug}/documents/${document.id}`,
        payload: {
          content: "# Updated\n",
          baseRevision: document.revision,
        },
      }),
    );
    expect(saved.content).toBe("# Updated\n");

    const conflict = await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${first.slug}/documents/${document.id}`,
      payload: {
        content: "# Stale\n",
        baseRevision: document.revision,
      },
    });
    expect(conflict.statusCode).toBe(409);

    const missing = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${second.slug}/documents/${document.id}`,
    });
    expect(missing.statusCode).toBe(404);
  });

  it("duplicates branches, remaps relative links, and warns on delete", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Docs", slug: "dup-demo" },
      }),
    );

    const parent = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Parent", parentId: null },
      }),
    );
    const child = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Child", parentId: parent.id },
      }),
    );

    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${project.slug}/documents/${parent.id}`,
      payload: {
        content: `See [Child](${child.file})\n`,
        baseRevision: parent.revision,
      },
    });

    const duplicate = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents/${parent.id}/duplicate`,
        payload: { includeChildren: true },
      }),
    );
    expect(duplicate.content).toContain(".md");
    expect(duplicate.content).not.toContain(`](${child.file})`);

    const preview = json<{
      descendantCount: number;
      referencedBy: Array<{ id: string }>;
    }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/documents/${child.id}/delete-preview`,
      }),
    );
    expect(preview.descendantCount).toBe(0);
  });

  it("uploads images with relative markdown and blocks path traversal", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Assets", slug: "assets-demo" },
      }),
    );
    const document = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Page", parentId: null },
      }),
    );

    const multipart = createMultipartBody("diagram.png", pngBuffer(), {
      documentId: document.id,
    });
    const uploaded = json<{ asset: AssetSummary; markdown?: string }>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/assets`,
        headers: {
          "content-type": `multipart/form-data; boundary=${multipart.boundary}`,
        },
        payload: multipart.body,
      }),
    );
    expect(uploaded.markdown).toContain("../assets/images/");

    const rejected = createMultipartBody("notes.txt", textBuffer());
    const invalid = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/assets`,
      headers: {
        "content-type": `multipart/form-data; boundary=${rejected.boundary}`,
      },
      payload: rejected.body,
    });
    expect(invalid.statusCode).toBe(400);

    await expect(
      resolveInsideRoot(join(dataRoot, "projects", project.slug), "../secrets"),
    ).rejects.toBeTruthy();
  });

  it("moves pages in navigation only and keeps file names", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Move", slug: "move-demo" },
      }),
    );
    const root = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Root", parentId: null },
      }),
    );
    const leaf = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Leaf", parentId: null },
      }),
    );

    await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${project.slug}/navigation/nodes/${leaf.id}`,
      payload: { action: "move", parentId: root.id, index: 0 },
    });

    const navigation = json<{ navigation: NavigationDocument }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );
    const moved = navigation.navigation.items[0]?.children?.[0] as
      Page | undefined;
    expect(moved?.file).toBe(leaf.file);
  });
});
