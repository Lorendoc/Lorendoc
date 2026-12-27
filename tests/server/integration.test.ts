import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { afterEach, expect, it } from "vitest";
import { fromBufferPromise } from "yauzl";
import { z } from "zod";

import { buildApp } from "../../src/service/app.js";

const prefix = "/api/v1/integration";
const reader = "r".repeat(43);
const writer = "w".repeat(43);
const admin = "a".repeat(43);
const config = JSON.stringify([
  { token: reader, projects: ["guide"], access: "read" },
  { token: writer, projects: ["guide"], access: "write" },
  { token: admin, projects: "*", access: "write" },
]);
const websiteZip = prefix + "/projects/guide/export/website/zip";

const fixtures: Array<{ app: ReturnType<typeof buildApp>; root: string }> = [];
function fixture(integrationGrants?: string) {
  const root = mkdtempSync(join(tmpdir(), "lorendoc-integration-"));
  const app = buildApp({ dataRoot: root, integrationGrants });
  fixtures.push({ app, root });
  return app;
}
afterEach(async () => {
  for (const { app, root } of fixtures.splice(0)) {
    await app.close().catch(() => undefined);
    rmSync(root, { force: true, recursive: true });
  }
});

it("keeps the integration opt-in and rejects invalid grant configuration", async () => {
  expect((await fixture().inject(prefix + "/projects")).statusCode).toBe(404);
  await expect(fixture("invalid").ready()).rejects.toThrow(
    "Invalid LORENDOC_INTEGRATION_GRANTS configuration",
  );
});

it("enforces bearer authentication, project visibility and read/write permissions", async () => {
  const app = fixture(config);
  const projects = prefix + "/projects";
  const request = (token: string) => ({ authorization: `Bearer ${token}` });
  for (const slug of ["guide", "private-docs"]) {
    expect(
      (
        await app.inject({
          method: "POST",
          url: projects,
          headers: request(admin),
          payload: { title: slug, slug },
        })
      ).statusCode,
    ).toBe(201);
  }
  expect((await app.inject(projects)).statusCode).toBe(401);
  expect((await app.inject(websiteZip)).statusCode).toBe(401);
  const missingBuild = await app.inject({
    url: websiteZip,
    headers: request(reader),
  });
  expect(missingBuild.statusCode).toBe(404);
  expect(missingBuild.json<unknown>()).toMatchObject({
    error: { code: "BUILD_NOT_FOUND" },
  });
  const privateBuild = await app.inject({
    url: prefix + "/projects/private-docs/export/website/zip",
    headers: request(reader),
  });
  expect(privateBuild.statusCode).toBe(404);
  expect(privateBuild.json<unknown>()).toMatchObject({
    error: { code: "PROJECT_NOT_FOUND" },
  });
  expect(
    (await app.inject({ url: projects, headers: request("x".repeat(43)) }))
      .headers["www-authenticate"],
  ).toBe("Bearer");
  const visible = await app.inject({ url: projects, headers: request(reader) });
  expect(visible.json<unknown>()).toEqual({
    items: [expect.objectContaining({ slug: "guide" })],
  });
  expect(
    (
      await app.inject({
        url: projects + "/private-docs",
        headers: request(writer),
      })
    ).statusCode,
  ).toBe(404);
  expect(
    (
      await app.inject({
        method: "POST",
        url: projects,
        headers: request(writer),
        payload: { title: "Other", slug: "other" },
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await app.inject({
        method: "PATCH",
        url: projects + "/guide",
        headers: request(reader),
        payload: { title: "Guide", baseRevision: "value" },
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await app.inject({
        method: "PATCH",
        url: projects + "/guide",
        headers: request(writer),
        payload: {
          projectSlug: "private-docs",
          title: "Guide",
          baseRevision: "value",
        },
      })
    ).statusCode,
  ).toBe(400);
  const spec = await app.inject({
    url: prefix + "/openapi.json",
    headers: request(reader),
  });
  const openApi = spec.json<{
    paths: Record<string, { delete: { parameters: unknown[] } }>;
  }>();
  expect(
    openApi.paths["/projects/{projectSlug}/pages/{pageId}"]?.delete.parameters,
  ).toContainEqual(
    expect.objectContaining({ name: "baseRevision", in: "query" }),
  );
  expect(openApi).toMatchObject({
    openapi: "3.1.0",
    security: [{ bearerAuth: [] }],
    paths: {
      "/projects/{projectSlug}/export/website/zip": {
        get: {
          operationId: "download_website_zip",
          responses: { 200: { content: { "application/zip": {} } } },
        },
      },
      "/projects/{projectSlug}/pages/{pageId}": {
        put: {
          operationId: "update_page",
          requestBody: {
            content: {
              "application/json": {
                schema: { required: ["content", "baseRevision"] },
              },
            },
          },
        },
      },
    },
  });
});

it("shares editor revisions and runs navigation, assets, search, validation and builds", async () => {
  const app = fixture(config);
  const headers = { authorization: `Bearer ${writer}` };
  const api = "/api/v1/projects/guide";
  const project = prefix + "/projects/guide";
  await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: { title: "Guide", slug: "guide" },
  });
  const get = (path: string) => app.inject({ url: project + path, headers });
  const nav = (await get("/navigation")).json<{ revision: string }>();
  const first = await app.inject({
    method: "POST",
    url: project + "/pages",
    headers,
    payload: { title: "Install", parentId: null, baseRevision: nav.revision },
  });
  expect(first.statusCode).toBe(201);
  const page = first.json<{ id: string; revision: string }>();
  const path = `/pages/${page.id}`;
  const content =
    "# Install\n\n## System requirements\n\nUse the latest application build.\n";
  const saved = await app.inject({
    method: "PUT",
    url: api + "/documents/" + page.id,
    payload: { content, baseRevision: page.revision },
  });
  expect(saved.statusCode).toBe(200);
  const stale = await app.inject({
    method: "PUT",
    url: project + path,
    headers,
    payload: { content: "stale", baseRevision: page.revision },
  });
  expect(stale.statusCode).toBe(409);
  expect((await get(path)).json<unknown>()).toMatchObject({ content });
  const move = await app.inject({
    method: "PATCH",
    url: project + "/navigation/" + page.id,
    headers,
    payload: { index: 0, parentId: null, baseRevision: nav.revision },
  });
  expect(move.statusCode).toBe(409);
  expect(
    (await get("/search?query=system%20requirements")).json<unknown>(),
  ).toMatchObject({
    items: [{ pageId: page.id, headings: [{ title: "System requirements" }] }],
  });
  const validation = await app.inject({
    method: "POST",
    url: project + path + "/validate",
    headers,
    payload: { source: "![Missing](../assets/images/absent.png)" },
  });
  expect(validation.json<unknown>()).toMatchObject({
    diagnostics: [expect.objectContaining({ code: "MISSING_ASSET" })],
  });
  const image =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0y0AAAAASUVORK5CYII=";
  const uploaded = await app.inject({
    method: "POST",
    url: project + "/assets",
    headers,
    payload: { fileName: "diagram.png", contentBase64: image },
  });
  expect(uploaded.statusCode).toBe(201);
  const { asset } = uploaded.json<{ asset: { id: string } }>();
  expect((await get("/assets/" + asset.id)).json<unknown>()).toEqual({
    contentBase64: image,
    mediaType: "image/png",
  });
  const built = await app.inject({
    method: "POST",
    url: project + "/build",
    headers,
  });
  expect(built.json<unknown>()).toMatchObject({
    status: "success",
    pageCount: 1,
    download: {
      path: websiteZip,
      fileName: "guide-website.zip",
      contentType: "application/zip",
    },
  });
  expect(built.json<unknown>()).not.toHaveProperty("outputDirectory");
  expect((await get("/build")).json<unknown>()).toMatchObject({
    buildAvailable: true,
    download: { path: websiteZip },
  });
});

it("authors a guide through MCP and downloads the static site through the authenticated API", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } =
    await import("@modelcontextprotocol/sdk/inMemory.js");
  const { createMcpServer } =
    await import("../../src/service/integration/mcp.js");
  const app = fixture(config);
  const origin = new URL(await app.listen({ host: "127.0.0.1", port: 0 }));
  const server = createMcpServer(origin, admin);
  const client = new Client({ name: "documentation-agent", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const projectSlug = "guide";
  const content =
    "# Installation\n\n## Set up the product\n\nFollow the installation instructions.\n";

  async function call(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<unknown> {
    const result = await client.callTool({
      name,
      arguments: { projectSlug, ...args },
    });
    expect(result.isError).toBeUndefined();
    const {
      content: [message],
    } = z
      .object({
        content: z.tuple([
          z.object({ type: z.literal("text"), text: z.string() }),
        ]),
      })
      .parse(result);
    return JSON.parse(message.text) as unknown;
  }

  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const projectResult = await client.callTool({
      name: "create_project",
      arguments: { slug: projectSlug, title: "Guide" },
    });
    expect(projectResult.isError).toBeUndefined();
    const nav = z
      .object({ revision: z.string() })
      .parse(await call("get_navigation"));
    const page = z.object({ id: z.string(), revision: z.string() }).parse(
      await call("create_page", {
        title: "Installation",
        parentId: null,
        baseRevision: nav.revision,
      }),
    );
    await call("update_page", {
      pageId: page.id,
      baseRevision: page.revision,
      content,
    });
    expect(await call("validate_page", { pageId: page.id })).toMatchObject({
      valid: true,
    });
    const build = z
      .object({
        status: z.literal("success"),
        download: z.object({ path: z.string() }),
      })
      .parse(await call("build_site"));
    expect(build.download.path).toBe(websiteZip);
    const response = await fetch(new URL(build.download.path, origin), {
      headers: { authorization: `Bearer ${reader}` },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="guide-website.zip"',
    );
    expect(response.headers.get("content-type")).toContain("application/zip");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const archive = await fromBufferPromise(
      Buffer.from(await response.arrayBuffer()),
    );
    const files: string[] = [];
    for await (const entry of archive.eachEntry()) {
      files.push(entry.fileName);
      if (
        entry.fileName === "installation/index.html" ||
        entry.fileName === "index.html"
      ) {
        const stream = await archive.openReadStreamPromise(entry);
        const html = await text(stream);
        expect(html).not.toContain('rel="icon"');
        if (entry.fileName === "installation/index.html") {
          expect(html).toContain("Follow the installation instructions.");
        }
      }
    }
    expect(files).toEqual(
      expect.arrayContaining([
        "index.html",
        "installation/index.html",
        "static/viewer.js",
        "static/search.json",
      ]),
    );
    expect(files.some((name) => name.endsWith(".ico"))).toBe(false);
    expect(
      files.some(
        (name) => name.startsWith("content/") || name.endsWith("lorendoc.json"),
      ),
    ).toBe(false);
  } finally {
    await client.close();
    await server.close();
  }
});

it("discovers SDK tools and maps scoped MCP calls to REST", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } =
    await import("@modelcontextprotocol/sdk/inMemory.js");
  const { createMcpServer } =
    await import("../../src/service/integration/mcp.js");
  const app = fixture(config);
  const origin = new URL(await app.listen({ host: "127.0.0.1", port: 0 }));
  await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: { title: "Guide", slug: "guide" },
  });
  const server = createMcpServer(origin, reader);
  const client = new Client({ name: "lorendoc-tests", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toContain("get_project");
    const result = await client.callTool({
      name: "get_project",
      arguments: { projectSlug: "guide" },
    });
    expect(result).toMatchObject({
      content: [
        {
          type: "text",
          text: expect.stringContaining('"slug":"guide"') as unknown,
        },
      ],
    });
    expect(result.isError).toBeUndefined();
    const denied = await client.callTool({
      name: "create_project",
      arguments: { slug: "another-guide", title: "Another Guide" },
    });
    expect(denied.isError).toBe(true);
    expect(JSON.stringify(denied.content)).toContain("FORBIDDEN");
  } finally {
    await client.close();
    await server.close();
  }
});
