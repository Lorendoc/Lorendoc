/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import type { LightMyRequestResponse } from "fastify";

import { buildApp } from "../../src/service/app.js";
import type { DocumentPayload, ProjectRecord } from "../../src/web/types.js";
import type {
  ViewerResponse,
  ViewerSearchIndex,
} from "../../src/service/viewer/types.js";

const openApps: ReturnType<typeof buildApp>[] = [];
const temporaryRoots: string[] = [];

function json<T>(response: LightMyRequestResponse): T {
  return response.json() as T;
}

function createDataRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "lorendoc-viewer-"));
  temporaryRoots.push(root);
  return root;
}

function openApp(dataRoot = createDataRoot()): ReturnType<typeof buildApp> {
  const app = buildApp({ dataRoot });
  openApps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
  temporaryRoots.splice(0).forEach((root) => {
    rmSync(root, { force: true, recursive: true });
  });
});

async function seedProject(
  app: ReturnType<typeof buildApp>,
): Promise<{ project: ProjectRecord; pages: DocumentPayload[] }> {
  const project = json<ProjectRecord>(
    await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { title: "Spreadwing", slug: "spreadwing" },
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
        "# Introduction\n\n:::warning[Read first]\nWelcome. [Setup](getting-started.md)\n:::\n",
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
      content: "# Getting Started\n\nOverview.\n",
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
  const installationSaved = json<DocumentPayload>(
    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${project.slug}/documents/${installation.id}`,
      payload: {
        content:
          "# Installation\n\n## Requirements\n\n- Node.js\n\n## Quick Start\n\n```bash\nnpm ci\n```\n\n[Docker](docker.md)\n",
        baseRevision: installation.revision,
      },
    }),
  );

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
      content: "# Docker\n\n## Compose\n\nUse compose.\n",
      baseRevision: docker.revision,
    },
  });

  return {
    project,
    pages: [intro, gettingStarted, installationSaved, docker],
  };
}

describe("viewer API", () => {
  it("opens the first page at the project root", async () => {
    const app = openApp();
    const { project } = await seedProject(app);

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${project.slug}/viewer`,
    });
    expect(response.statusCode).toBe(200);
    const body = json<ViewerResponse>(response);
    expect(body.status).toBe("ok");
    if (body.status !== "ok") {
      return;
    }
    expect(body.page.title).toBe("Introduction");
    expect(body.page.href).toBe("/view/spreadwing/introduction");
    expect(body.article.html).toContain("<h1");
    expect(body.article.html).toContain("ld-callout ld-callout-warning");
    expect(body.article.html).toContain("/view/spreadwing/getting-started");
    expect(body.article.html).not.toContain(":::warning");
    expect(body.previous).toBeNull();
    expect(body.next?.title).toBe("Getting Started");
  });

  it("opens nested pages with breadcrumbs and previous/next", async () => {
    const app = openApp();
    const { project } = await seedProject(app);

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${project.slug}/viewer?path=${encodeURIComponent("getting-started/installation")}`,
    });
    const body = json<ViewerResponse>(response);
    expect(body.status).toBe("ok");
    if (body.status !== "ok") {
      return;
    }

    expect(body.page.title).toBe("Installation");
    expect(body.breadcrumbs.map((item) => item.title)).toEqual([
      "Getting Started",
      "Installation",
    ]);
    expect(body.previous?.title).toBe("Getting Started");
    expect(body.next?.title).toBe("Docker");
    expect(body.article.headings.map((item) => item.id)).toContain(
      "requirements",
    );
    expect(body.article.html).toContain("code-block");
    expect(body.article.html).toContain(
      "/view/spreadwing/getting-started/installation/docker",
    );
    expect(JSON.stringify(body)).not.toContain(".md");
    expect(JSON.stringify(body)).not.toContain("content/");
  });

  it("returns empty status for projects without pages", async () => {
    const app = openApp();
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Empty", slug: "empty-docs" },
      }),
    );

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${project.slug}/viewer`,
    });
    expect(response.statusCode).toBe(200);
    expect(json<ViewerResponse>(response)).toEqual({
      status: "empty",
      project: { title: "Empty", slug: "empty-docs" },
    });
  });

  it("returns 404 for missing projects and pages", async () => {
    const app = openApp();
    const { project } = await seedProject(app);

    expect(
      (
        await app.inject({
          method: "GET",
          url: "/api/v1/projects/missing/viewer",
        })
      ).statusCode,
    ).toBe(404);

    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/projects/${project.slug}/viewer?path=does-not-exist`,
        })
      ).statusCode,
    ).toBe(404);
  });

  it("keeps source markdown unchanged while viewing", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const { project, pages } = await seedProject(app);
    const installation = pages[2];
    if (installation === undefined) {
      throw new Error("expected installation page");
    }

    const before = readFileSync(
      join(dataRoot, "projects", project.slug, "content", installation.file),
      "utf8",
    );

    await app.inject({
      method: "GET",
      url: `/api/v1/projects/${project.slug}/viewer?path=${encodeURIComponent("getting-started/installation")}`,
    });

    const after = readFileSync(
      join(dataRoot, "projects", project.slug, "content", installation.file),
      "utf8",
    );
    expect(after).toBe(before);
  });

  it("builds a search index and refreshes after document edits", async () => {
    const app = openApp();
    const { project, pages } = await seedProject(app);
    const docker = pages[3];
    if (docker === undefined) {
      throw new Error("expected docker page");
    }

    const first = json<ViewerSearchIndex>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/viewer/search-index`,
      }),
    );
    expect(first.entries.some((entry) => entry.title === "Installation")).toBe(
      true,
    );
    expect(
      first.entries
        .find((entry) => entry.title === "Docker")
        ?.headings.some((heading) => heading.title === "Compose"),
    ).toBe(true);

    const current = json<DocumentPayload>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/documents/${docker.id}`,
      }),
    );
    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${project.slug}/documents/${docker.id}`,
      payload: {
        content: "# Docker\n\n## Runtime Flags\n\nUpdated.\n",
        baseRevision: current.revision,
      },
    });

    // Ensure mtime differences are visible on all filesystems.
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });

    const second = json<ViewerSearchIndex>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/viewer/search-index`,
      }),
    );
    expect(
      second.entries
        .find((entry) => entry.title === "Docker")
        ?.headings.some((heading) => heading.title === "Runtime Flags"),
    ).toBe(true);
  });

  it("isolates search indexes between projects", async () => {
    const app = openApp();
    await seedProject(app);
    const other = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Other", slug: "other" },
      }),
    );
    const page = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${other.slug}/documents`,
        payload: { title: "Only Here", parentId: null },
      }),
    );
    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${other.slug}/documents/${page.id}`,
      payload: {
        content: "# Only Here\n",
        baseRevision: page.revision,
      },
    });

    const spreadwing = json<ViewerSearchIndex>(
      await app.inject({
        method: "GET",
        url: "/api/v1/projects/spreadwing/viewer/search-index",
      }),
    );
    const otherIndex = json<ViewerSearchIndex>(
      await app.inject({
        method: "GET",
        url: "/api/v1/projects/other/viewer/search-index",
      }),
    );

    expect(
      spreadwing.entries.some((entry) => entry.title === "Only Here"),
    ).toBe(false);
    expect(
      otherIndex.entries.some((entry) => entry.title === "Installation"),
    ).toBe(false);
  });
});
