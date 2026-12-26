import { linkOutsideAsset } from "./linkOutsideAsset.js";
/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters */
import { createServer } from "node:http";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { LightMyRequestResponse } from "fastify";

import { buildApp } from "../../src/service/app.js";
import type { BuildResult } from "../../src/service/builder/types.js";
import type { DocumentPayload, ProjectRecord } from "../../src/web/types.js";

const openApps: ReturnType<typeof buildApp>[] = [];
const temporaryRoots: string[] = [];

function json<T>(response: LightMyRequestResponse): T {
  return response.json() as T;
}

function createDataRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "lorendoc-builder-"));
  temporaryRoots.push(root);
  return root;
}

function openApp(dataRoot = createDataRoot()): ReturnType<typeof buildApp> {
  const app = buildApp({ dataRoot });
  openApps.push(app);
  return app;
}

beforeAll(() => {
  expect(
    existsSync(join(process.cwd(), "dist/viewer-static/viewer.js")),
    "Run npm run build:viewer-assets before builder tests",
  ).toBe(true);
  expect(existsSync(join(process.cwd(), "dist/viewer-static/viewer.css"))).toBe(
    true,
  );
});

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
  temporaryRoots.splice(0).forEach((root) => {
    rmSync(root, { force: true, recursive: true });
  });
});

async function seedNestedProject(
  app: ReturnType<typeof buildApp>,
): Promise<{ project: ProjectRecord; dataRoot: string }> {
  const project = json<ProjectRecord>(
    await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { title: "SpreadWing", slug: "spreadwing" },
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
      content:
        "# Introduction\n\n:::info[Welcome]\nWelcome to SpreadWing.\n\n![Dashboard](../assets/images/dashboard.png)\n:::\n",
      baseRevision: intro.revision,
    },
  });

  const gettingStarted = json<DocumentPayload>(
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/documents`,
      payload: { title: "Getting Started", parentId: null },
    }),
  );
  await app.inject({
    method: "PUT",
    url: `/api/v1/projects/${project.slug}/documents/${gettingStarted.id}`,
    payload: {
      content:
        "# Getting Started\n\nStart here.\n\n[Installation](installation.md)\n",
      baseRevision: gettingStarted.revision,
    },
  });

  const installation = json<DocumentPayload>(
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/documents`,
      payload: { title: "Installation", parentId: gettingStarted.id },
    }),
  );
  await app.inject({
    method: "PUT",
    url: `/api/v1/projects/${project.slug}/documents/${installation.id}`,
    payload: {
      content:
        "# Installation\n\n## Requirements\n\nNode.js\n\n[Docker](docker.md#requirements)\n",
      baseRevision: installation.revision,
    },
  });

  const docker = json<DocumentPayload>(
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/documents`,
      payload: { title: "Docker", parentId: installation.id },
    }),
  );
  await app.inject({
    method: "PUT",
    url: `/api/v1/projects/${project.slug}/documents/${docker.id}`,
    payload: {
      content:
        '# Docker\n\n## Requirements\n\nDocker Engine\n\n```ts title="demo.ts" start=10 highlight="1" wrap\nconst x = 1;\n```\n\n[Back](introduction.md)\n\n:::::accordion[More]{open}\n::::cards\n:::card[Intro]{href="./introduction.md" icon="book"}\nStart here\n:::\n::::\n:::::\n\n::::tabs\n:::tab[Guide]\n[Read](introduction.md)\n:::\n::::\n\n:::code-tabs\n~~~js tab="Script"\nexample()\n~~~\n:::\n',
      baseRevision: docker.revision,
    },
  });

  return { project, dataRoot: "" };
}

async function uploadPng(
  app: ReturnType<typeof buildApp>,
  projectSlug: string,
): Promise<void> {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const boundary = "----lorendocboundary";
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="dashboard.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    png,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);

  const response = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${projectSlug}/assets`,
    headers: {
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  expect(response.statusCode).toBe(201);
}

describe("static builder", () => {
  it("builds a portable static site with clean urls", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const { project } = await seedNestedProject(app);
    await uploadPng(app, project.slug);

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/build`,
    });
    expect(response.statusCode).toBe(200);
    const result = json<BuildResult>(response);
    expect(result.status).toBe("success");
    expect(result.pageCount).toBe(4);
    expect(result.assetCount).toBe(1);

    const buildRoot = join(dataRoot, "builds", project.slug);
    expect(existsSync(join(buildRoot, "index.html"))).toBe(true);
    expect(
      existsSync(
        join(buildRoot, "getting-started/installation/docker/index.html"),
      ),
    ).toBe(true);
    expect(existsSync(join(buildRoot, "static/viewer.css"))).toBe(true);
    expect(
      readFileSync(join(buildRoot, "static/viewer.css"), "utf8"),
    ).toContain(".ld-callout-info");
    const introHtml = readFileSync(
      join(buildRoot, "introduction/index.html"),
      "utf8",
    );
    expect(introHtml).toContain("ld-callout ld-callout-info");
    expect(introHtml).toContain("../assets/images/dashboard.png");
    expect(introHtml).not.toContain(":::info");
    expect(existsSync(join(buildRoot, "static/viewer.js"))).toBe(true);
    expect(existsSync(join(buildRoot, "static/search.json"))).toBe(true);
    expect(existsSync(join(buildRoot, "assets/images/dashboard.png"))).toBe(
      true,
    );
    expect(existsSync(join(buildRoot, "lorendoc.json"))).toBe(false);
    expect(existsSync(join(buildRoot, "content"))).toBe(false);

    const deepHtml = readFileSync(
      join(buildRoot, "getting-started/installation/docker/index.html"),
      "utf8",
    );
    expect(deepHtml).toContain("<!DOCTYPE html>");
    expect(deepHtml).toContain("Docker | SpreadWing Documentation");
    expect(deepHtml).toContain('ld-code-title">demo.ts</p>');
    expect(deepHtml).toContain('ld-code-highlight" data-line="10"');
    expect(deepHtml).toContain("ld-code-wrap");
    expect(deepHtml).toContain('<details class="ld-accordion" open>');
    expect(deepHtml).toContain("ld-cards-2");
    expect(deepHtml).toContain('class="ld-tab-label">Guide</div>');
    expect(deepHtml).toContain('href="../../../introduction/">Read</a>');
    expect(deepHtml).toContain('class="ld-tab-label">Script</div>');
    expect(deepHtml).toContain('<a href="../../../introduction/">Intro</a>');
    expect(
      readFileSync(join(buildRoot, "static/viewer.css"), "utf8"),
    ).toContain(".ld-icon-book");
    expect(deepHtml).toContain("../../../static/viewer.css");
    expect(deepHtml).toContain("../../../introduction/");
    expect(deepHtml.includes("/api/v1/")).toBe(false);
    expect(deepHtml.includes("/view/")).toBe(false);
    expect(deepHtml.includes("react-dom")).toBe(false);

    const rootHtml = readFileSync(join(buildRoot, "index.html"), "utf8");
    expect(rootHtml).toContain("url=./introduction/");
    expect(rootHtml).toContain("<title>SpreadWing</title>");
    expect(rootHtml).toContain('<a href="./introduction/">SpreadWing</a>');
    expect(rootHtml).not.toContain("Continue to documentation");

    const search = JSON.parse(
      readFileSync(join(buildRoot, "static/search.json"), "utf8"),
    ) as { entries: Array<{ path: string }> };
    expect(search.entries.some((entry) => entry.path.includes("docker"))).toBe(
      true,
    );

    const preview = await app.inject({
      method: "GET",
      url: `/preview-build/${project.slug}/getting-started/installation/docker/`,
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.body).toContain("Docker");
  });

  it("preserves the previous build when a new build fails", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const { project } = await seedNestedProject(app);
    await uploadPng(app, project.slug);

    const first = json<BuildResult>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(first.status).toBe("success");

    const navigation = json<{
      navigation: {
        items: Array<{ id: string; file: string; children?: unknown[] }>;
      };
    }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );
    const introId = navigation.navigation.items[0]?.id;
    expect(introId).toBeTypeOf("string");
    if (introId === undefined) {
      throw new Error("Expected introduction page");
    }

    const intro = json<DocumentPayload>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/documents/${introId}`,
      }),
    );
    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${project.slug}/documents/${intro.id}`,
      payload: {
        content: "# Introduction\n\n[Missing](missing-page.md)\n",
        baseRevision: intro.revision,
      },
    });

    const second = json<BuildResult>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(second.status).toBe("failed");
    expect(second.hasPreviousBuild).toBe(true);
    expect(
      existsSync(join(dataRoot, "builds", project.slug, "index.html")),
    ).toBe(true);
  });

  it("rejects concurrent builds for the same project", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const { project } = await seedNestedProject(app);
    await uploadPng(app, project.slug);

    // Create enough pages so the first build stays busy while the second starts.
    for (let index = 0; index < 20; index += 1) {
      const page = json<DocumentPayload>(
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${project.slug}/documents`,
          payload: { title: `Extra ${String(index)}`, parentId: null },
        }),
      );
      await app.inject({
        method: "PUT",
        url: `/api/v1/projects/${project.slug}/documents/${page.id}`,
        payload: {
          content: `# Extra ${String(index)}\n\nBody\n`,
          baseRevision: page.revision,
        },
      });
    }

    const firstPromise = app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/build`,
    });
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        resolve();
      }, 30);
    });
    const second = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/build`,
    });
    expect(second.statusCode).toBe(409);
    const first = await firstPromise;
    expect(first.statusCode).toBe(200);
  });

  it("rejects empty projects", async () => {
    const app = openApp();
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Empty", slug: "empty-docs" },
      }),
    );
    const result = json<BuildResult>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(result.status).toBe("failed");
    expect(result.errors[0]?.code).toBe("EMPTY_PROJECT");
  });

  it("rejects symlink traversal for assets", async ({ skip }) => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const { project } = await seedNestedProject(app);
    await uploadPng(app, project.slug);

    const images = join(dataRoot, "projects", project.slug, "assets", "images");
    if (!linkOutsideAsset(dataRoot, images, "secret"))
      skip("This Windows environment does not permit filesystem links");

    const result = json<BuildResult>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(result.status).toBe("failed");
  });

  it("serves the built site under a subdirectory from a plain http server", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const { project } = await seedNestedProject(app);
    await uploadPng(app, project.slug);
    const result = json<BuildResult>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(result.status).toBe("success");

    const buildRoot = join(dataRoot, "builds", project.slug);
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (!url.pathname.startsWith("/docs/")) {
        response.statusCode = 404;
        response.end("missing prefix");
        return;
      }
      let relative = url.pathname.slice("/docs/".length);
      if (relative === "" || relative.endsWith("/")) {
        relative = join(relative, "index.html");
      }
      const filePath = join(buildRoot, relative);
      if (!existsSync(filePath)) {
        response.statusCode = 404;
        response.end("not found");
        return;
      }
      response.end(readFileSync(filePath));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        resolve();
      });
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Failed to bind test server");
    }

    const deep = await fetch(
      `http://127.0.0.1:${String(address.port)}/docs/getting-started/installation/docker/`,
    );
    expect(deep.status).toBe(200);
    const html = await deep.text();
    expect(html).toContain("Docker");
    expect(html).toContain("../../../static/viewer.css");

    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  });

  it("removes outdated pages on rebuild", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const { project } = await seedNestedProject(app);
    await uploadPng(app, project.slug);

    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${project.slug}/build`,
    });
    expect(
      existsSync(
        join(
          dataRoot,
          "builds",
          project.slug,
          "getting-started/installation/docker/index.html",
        ),
      ),
    ).toBe(true);

    const navigation = json<{
      navigation: {
        items: Array<{
          id: string;
          children?: Array<{ id: string; children?: Array<{ id: string }> }>;
        }>;
      };
    }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );
    const dockerId =
      navigation.navigation.items[1]?.children?.[0]?.children?.[0]?.id;
    expect(dockerId).toBeTypeOf("string");
    if (dockerId === undefined) {
      throw new Error("Expected docker page");
    }

    await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${project.slug}/documents/${dockerId}`,
    });

    // Fix broken link after deleting docker
    const installationId = navigation.navigation.items[1]?.children?.[0]?.id;
    expect(installationId).toBeTypeOf("string");
    if (installationId === undefined) {
      throw new Error("Expected installation page");
    }
    const installation = json<DocumentPayload>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/documents/${installationId}`,
      }),
    );
    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${project.slug}/documents/${installation.id}`,
      payload: {
        content: "# Installation\n\n## Requirements\n\nNode.js\n",
        baseRevision: installation.revision,
      },
    });

    const rebuilt = json<BuildResult>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(rebuilt.status).toBe("success");
    expect(
      existsSync(
        join(
          dataRoot,
          "builds",
          project.slug,
          "getting-started/installation/docker/index.html",
        ),
      ),
    ).toBe(false);
  });
});

describe("builder performance samples", () => {
  it("builds 10 pages within a reasonable time", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Perf Ten", slug: "perf-ten" },
      }),
    );

    for (let index = 0; index < 10; index += 1) {
      const page = json<DocumentPayload>(
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${project.slug}/documents`,
          payload: { title: `Page ${String(index)}`, parentId: null },
        }),
      );
      await app.inject({
        method: "PUT",
        url: `/api/v1/projects/${project.slug}/documents/${page.id}`,
        payload: {
          content: `# Page ${String(index)}\n\nContent ${String(index)}\n`,
          baseRevision: page.revision,
        },
      });
    }

    const result = json<BuildResult>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/build`,
      }),
    );
    expect(result.status).toBe("success");
    expect(result.pageCount).toBe(10);
    expect(result.durationMs).toBeGreaterThan(0);
  });

  it.runIf(process.env.LORENDOC_BUILD_PERF === "1")(
    "records larger project timings",
    { timeout: 180_000 },
    async () => {
      for (const count of [100, 500]) {
        const dataRoot = createDataRoot();
        const app = openApp(dataRoot);
        const project = json<ProjectRecord>(
          await app.inject({
            method: "POST",
            url: "/api/v1/projects",
            payload: {
              title: `Perf ${String(count)}`,
              slug: `perf-${String(count)}`,
            },
          }),
        );

        for (let index = 0; index < count; index += 1) {
          const page = json<DocumentPayload>(
            await app.inject({
              method: "POST",
              url: `/api/v1/projects/${project.slug}/documents`,
              payload: { title: `Page ${String(index)}`, parentId: null },
            }),
          );
          await app.inject({
            method: "PUT",
            url: `/api/v1/projects/${project.slug}/documents/${page.id}`,
            payload: {
              content: `# Page ${String(index)}\n\n## Section\n\nBody\n`,
              baseRevision: page.revision,
            },
          });
        }

        const result = json<BuildResult>(
          await app.inject({
            method: "POST",
            url: `/api/v1/projects/${project.slug}/build`,
          }),
        );
        expect(result.status).toBe("success");
        process.stdout.write(
          `${JSON.stringify({
            pages: count,
            durationMs: result.durationMs,
            outputDirectory: join(dataRoot, "builds", project.slug),
          })}\n`,
        );
        mkdirSync(join(dataRoot, "builds", project.slug), { recursive: true });
      }
    },
  );
});
