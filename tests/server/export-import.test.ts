/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { LightMyRequestResponse } from "fastify";
import { ZipFile } from "yazl";
import { fromBuffer, type Entry as ZipEntry } from "yauzl";

import { buildApp } from "../../src/service/app.js";
import type { DocumentPayload, ProjectRecord } from "../../src/web/types.js";

const openApps: ReturnType<typeof buildApp>[] = [];
const temporaryRoots: string[] = [];

function json<T>(response: LightMyRequestResponse): T {
  return response.json() as T;
}

function createDataRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "lorendoc-export-"));
  temporaryRoots.push(root);
  return root;
}

function openApp(dataRoot = createDataRoot()): ReturnType<typeof buildApp> {
  const app = buildApp({
    dataRoot,
    exportRoot: join(dataRoot, "exports"),
    maxImportBytes: 5 * 1024 * 1024,
    maxImportUncompressedBytes: 10 * 1024 * 1024,
    maxImportFiles: 100,
    maxImportFileBytes: 2 * 1024 * 1024,
    importTtlMs: 60_000,
  });
  openApps.push(app);
  return app;
}

beforeAll(() => {
  expect(existsSync(join(process.cwd(), "dist/viewer-static/viewer.js"))).toBe(
    true,
  );
});

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
  temporaryRoots.splice(0).forEach((root) => {
    rmSync(root, { force: true, recursive: true });
  });
});

async function seedProject(
  app: ReturnType<typeof buildApp>,
  slug = "spreadwing",
): Promise<ProjectRecord> {
  const project = json<ProjectRecord>(
    await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { title: "SpreadWing", slug },
    }),
  );
  const intro = json<DocumentPayload>(
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/documents`,
      payload: { title: "Introduction", parentId: null },
    }),
  );
  await app.inject({
    method: "PUT",
    url: `/api/v1/projects/${project.slug}/documents/${intro.id}`,
    payload: {
      content: "# Introduction\n\nWelcome.\n",
      baseRevision: intro.revision,
    },
  });
  return project;
}

function bufferFromZipResponse(response: LightMyRequestResponse): Buffer {
  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toContain("application/zip");
  return Buffer.from(response.rawPayload);
}

function listZipEntries(buffer: Buffer): Promise<string[]> {
  return new Promise((resolve, reject) => {
    fromBuffer(buffer, { lazyEntries: true }, (error, zipfile) => {
      if (error !== null) {
        reject(error instanceof Error ? error : new Error("Invalid ZIP"));
        return;
      }
      const names: string[] = [];
      zipfile.readEntry();
      zipfile.on("entry", (entry: ZipEntry) => {
        if (!entry.fileName.endsWith("/")) {
          names.push(entry.fileName);
        }
        zipfile.readEntry();
      });
      zipfile.on("end", () => {
        resolve(names);
      });
      zipfile.on("error", (zipError: Error) => {
        reject(zipError);
      });
    });
  });
}

async function createProjectZipBuffer(
  files: Record<string, string | Buffer>,
): Promise<Buffer> {
  const zipfile = new ZipFile();
  for (const [name, content] of Object.entries(files)) {
    zipfile.addBuffer(
      typeof content === "string" ? Buffer.from(content, "utf8") : content,
      name,
    );
  }
  zipfile.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zipfile.outputStream as unknown as AsyncIterable<Buffer>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** Minimal stored ZIP entry helper for security fixtures yazl refuses to create. */
function createUnsafeZipBuffer(
  entries: Array<{ name: string; content: string }>,
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.content, "utf8");
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const local = Buffer.concat([localHeader, name, data]);
    localParts.push(local);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(Buffer.concat([centralHeader, name]));
    offset += local.length;
  }

  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, central, end]);
}

describe("build metadata and freshness", () => {
  it("persists successful metadata and marks outdated after edits", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const project = await seedProject(app);

    const built = json<{ status: string; sourceHash?: string }>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(built.status).toBe("success");

    const status = json<{
      freshness: string;
      buildAvailable: boolean;
      lastSuccessfulBuild: { pageCount: number; sourceHash: string } | null;
    }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(status.buildAvailable).toBe(true);
    expect(status.freshness).toBe("up_to_date");
    expect(status.lastSuccessfulBuild?.pageCount).toBe(1);
    expect(status.lastSuccessfulBuild?.sourceHash.length).toBeGreaterThan(0);

    const nav = json<{ navigation: { items: Array<{ id: string }> } }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );
    const pageId = nav.navigation.items[0]?.id;
    expect(pageId).toBeTypeOf("string");
    const documentId = String(pageId);
    const doc = json<DocumentPayload>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/documents/${documentId}`,
      }),
    );
    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${project.slug}/documents/${documentId}`,
      payload: {
        content: "# Introduction\n\nChanged.\n",
        baseRevision: doc.revision,
      },
    });

    const outdated = json<{ freshness: string }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(outdated.freshness).toBe("outdated");
  });

  it("keeps last successful build after a failed rebuild", async () => {
    const app = openApp();
    const project = await seedProject(app);
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/build`,
    });

    const nav = json<{ navigation: { items: Array<{ id: string }> } }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );
    const pageId = nav.navigation.items[0]?.id;
    expect(pageId).toBeTypeOf("string");
    const documentId = String(pageId);
    const doc = json<DocumentPayload>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/documents/${documentId}`,
      }),
    );
    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${project.slug}/documents/${documentId}`,
      payload: {
        content: "# Broken\n\n[Missing](missing-page.md)\n",
        baseRevision: doc.revision,
      },
    });

    const failed = json<{
      status: string;
      hasPreviousBuild: boolean;
    }>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(failed.status).toBe("failed");
    expect(failed.hasPreviousBuild).toBe(true);

    const status = json<{
      buildAvailable: boolean;
      lastSuccessfulBuild: { pageCount: number } | null;
      lastBuildAttempt: { status: string } | null;
    }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(status.buildAvailable).toBe(true);
    expect(status.lastSuccessfulBuild?.pageCount).toBe(1);
    expect(status.lastBuildAttempt?.status).toBe("failed");
  });
});

describe("website and project export", () => {
  it("exports website zip without rebuilding", async () => {
    const app = openApp();
    const project = await seedProject(app);
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/build`,
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${project.slug}/export/website/zip`,
    });
    const buffer = bufferFromZipResponse(response);
    expect(String(response.headers["content-disposition"])).toContain(
      "spreadwing-website.zip",
    );
    const entries = await listZipEntries(buffer);
    expect(entries).toContain("index.html");
    expect(entries.some((name) => name.endsWith("viewer.css"))).toBe(true);
    expect(entries.some((name) => name.includes("lorendoc.json"))).toBe(false);
    expect(entries.some((name) => name.includes("navigation.json"))).toBe(
      false,
    );
  });

  it("exports website to folder with replace confirmation", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const project = await seedProject(app);
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/build`,
    });

    const first = json<{ destination: string; replaced: boolean }>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/export/website/folder`,
        payload: { replace: false },
      }),
    );
    expect(first.destination).toBe("data/exports/spreadwing/");
    expect(first.replaced).toBe(false);
    expect(
      existsSync(join(dataRoot, "exports", "spreadwing", "index.html")),
    ).toBe(true);

    const conflict = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/export/website/folder`,
      payload: { replace: false },
    });
    expect(conflict.statusCode).toBe(409);
    expect(json<{ error: { code: string } }>(conflict).error.code).toBe(
      "EXPORT_DESTINATION_EXISTS",
    );

    const replaced = json<{ replaced: boolean }>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/export/website/folder`,
        payload: { replace: true },
      }),
    );
    expect(replaced.replaced).toBe(true);
  });

  it("exports source project zip for empty and filled projects", async () => {
    const app = openApp();
    const empty = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Empty", slug: "empty-project" },
      }),
    );
    const emptyZip = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${empty.slug}/export/project`,
    });
    const emptyBuffer = bufferFromZipResponse(emptyZip);
    const emptyEntries = await listZipEntries(emptyBuffer);
    expect(emptyEntries).toContain("lorendoc.json");
    expect(emptyEntries).toContain("navigation.json");

    const project = await seedProject(app, "filled");
    const zip = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${project.slug}/export/project`,
    });
    const buffer = bufferFromZipResponse(zip);
    const entries = await listZipEntries(buffer);
    expect(entries).toContain("lorendoc.json");
    expect(entries).toContain("navigation.json");
    expect(entries.some((name) => name.startsWith("content/"))).toBe(true);
    expect(entries.some((name) => name.startsWith("builds/"))).toBe(false);
  });
});

describe("project import", () => {
  it("imports a previously exported project under a new slug", async () => {
    const app = openApp();
    const project = await seedProject(app);
    const exported = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${project.slug}/export/project`,
    });
    const zipBuffer = bufferFromZipResponse(exported);

    const boundary = "----lorendocimport";
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="spreadwing-project.zip"\r\nContent-Type: application/zip\r\n\r\n`,
      ),
      zipBuffer,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const validated = json<{
      importId: string;
      suggestedSlug: string;
      pageCount: number;
    }>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects/import/validate",
        headers: {
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload: body,
      }),
    );
    expect(validated.pageCount).toBe(1);
    expect(validated.suggestedSlug).toBe("spreadwing-imported");

    const imported = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects/import",
        payload: {
          importId: validated.importId,
          title: "SpreadWing Copy",
          slug: "spreadwing-copy",
        },
      }),
    );
    expect(imported.slug).toBe("spreadwing-copy");
    expect(imported.title).toBe("SpreadWing Copy");

    const nav = json<{ navigation: { items: Array<{ title: string }> } }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${imported.slug}/navigation`,
      }),
    );
    expect(nav.navigation.items[0]?.title).toBe("Introduction");

    const built = json<{ status: string }>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${imported.slug}/build`,
      }),
    );
    expect(built.status).toBe("success");
  });

  it("rejects duplicate slug and zip slip", async () => {
    const app = openApp();
    await seedProject(app);

    const validZip = await createProjectZipBuffer({
      "lorendoc.json": JSON.stringify({
        title: "Other",
        slug: "spreadwing",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
      "navigation.json": JSON.stringify({ schemaVersion: 1, items: [] }),
    });

    const boundary = "----dup";
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="dup.zip"\r\nContent-Type: application/zip\r\n\r\n`,
      ),
      validZip,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const validated = json<{ importId: string }>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects/import/validate",
        headers: {
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload: body,
      }),
    );
    const conflict = await app.inject({
      method: "POST",
      url: "/api/v1/projects/import",
      payload: {
        importId: validated.importId,
        title: "Other",
        slug: "spreadwing",
      },
    });
    expect(conflict.statusCode).toBe(409);
    expect(json<{ error: { code: string } }>(conflict).error.code).toBe(
      "PROJECT_ALREADY_EXISTS",
    );

    const slipZip = createUnsafeZipBuffer([
      { name: "../evil.txt", content: "nope" },
      {
        name: "lorendoc.json",
        content: JSON.stringify({
          title: "Evil",
          slug: "evil",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      },
      {
        name: "navigation.json",
        content: JSON.stringify({ schemaVersion: 1, items: [] }),
      },
    ]);
    const slipBoundary = "----slip";
    const slipBody = Buffer.concat([
      Buffer.from(
        `--${slipBoundary}\r\nContent-Disposition: form-data; name="file"; filename="slip.zip"\r\nContent-Type: application/zip\r\n\r\n`,
      ),
      slipZip,
      Buffer.from(`\r\n--${slipBoundary}--\r\n`),
    ]);
    const slip = await app.inject({
      method: "POST",
      url: "/api/v1/projects/import/validate",
      headers: {
        "content-type": `multipart/form-data; boundary=${slipBoundary}`,
      },
      payload: slipBody,
    });
    expect(slip.statusCode).toBe(400);
    expect(json<{ error: { code: string } }>(slip).error.code).toBe(
      "INVALID_ARCHIVE",
    );
  });
});
