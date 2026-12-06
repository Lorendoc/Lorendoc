/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import type { LightMyRequestResponse } from "fastify";

import { buildApp } from "../../src/service/app.js";
import { convertAllProjects } from "../../src/service/migrate.js";
import { isValidProjectSlug } from "../../src/service/storage/ids.js";
import { writeJsonAtomic } from "../../src/service/storage/fs.js";
import type {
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
  const root = mkdtempSync(join(tmpdir(), "lorendoc-storage-"));
  temporaryRoots.push(root);
  return root;
}

function openApp(dataRoot: string) {
  const app = buildApp({ dataRoot, logger: false });
  openApps.push(app);
  return app;
}

afterEach(async () => {
  while (openApps.length > 0) {
    const app = openApps.pop();
    if (app !== undefined) {
      await app.close();
    }
  }

  while (temporaryRoots.length > 0) {
    const root = temporaryRoots.pop();
    if (root !== undefined) {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

describe("flat storage and project slugs", () => {
  it("creates projects by slug and nested pages as flat files", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "SpreadWing Documentation", slug: "spreadwing" },
      }),
    );

    expect(project.slug).toBe("spreadwing");
    expect(isValidProjectSlug(project.slug)).toBe(true);
    expect(project).not.toHaveProperty("id");

    const parent = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Getting Started", parentId: null },
      }),
    );
    expect(parent.file).toBe("getting-started.md");
    expect(
      readFileSync(
        join(dataRoot, "projects", project.slug, "content", parent.file),
        "utf8",
      ),
    ).toContain("# Getting Started");

    const child = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Installation", parentId: parent.id },
      }),
    );
    expect(child.file).toBe("installation.md");

    const navigation = json<{ navigation: NavigationDocument }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );
    expect(navigation.navigation.schemaVersion).toBe(1);
    expect(navigation.navigation.items[0]?.children?.[0]?.file).toBe(
      "installation.md",
    );
  });

  it("rejects duplicate project slugs and renames title without moving directory", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { title: "One", slug: "docs" },
    });

    const conflict = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { title: "Two", slug: "docs" },
    });
    expect(conflict.statusCode).toBe(409);

    const renamed = json<ProjectRecord>(
      await app.inject({
        method: "PATCH",
        url: "/api/v1/projects/docs",
        payload: { title: "Docs Renamed" },
      }),
    );
    expect(renamed.slug).toBe("docs");
    expect(renamed.title).toBe("Docs Renamed");
    expect(
      readFileSync(join(dataRoot, "projects", "docs", "lorendoc.json"), "utf8"),
    ).toContain("Docs Renamed");
  });

  it("renames project slug by moving the project directory", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { title: "FireRoute", slug: "fireroute" },
    });
    await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { title: "Other", slug: "other" },
    });

    const conflict = await app.inject({
      method: "PATCH",
      url: "/api/v1/projects/fireroute",
      payload: { title: "FireRoute", slug: "other" },
    });
    expect(conflict.statusCode).toBe(409);

    const renamed = json<ProjectRecord>(
      await app.inject({
        method: "PATCH",
        url: "/api/v1/projects/fireroute",
        payload: { title: "Fire Route Docs", slug: "fire-route-docs" },
      }),
    );
    expect(renamed.slug).toBe("fire-route-docs");
    expect(renamed.title).toBe("Fire Route Docs");
    expect(existsSync(join(dataRoot, "projects", "fireroute"))).toBe(false);
    expect(existsSync(join(dataRoot, "projects", "fire-route-docs"))).toBe(
      true,
    );
    expect(
      readFileSync(
        join(dataRoot, "projects", "fire-route-docs", "lorendoc.json"),
        "utf8",
      ),
    ).toContain('"slug": "fire-route-docs"');
  });

  it("creates empty projects and deletes only the requested project", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    const keep = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Keep Me", slug: "keep-me" },
      }),
    );
    const remove = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Remove Me", slug: "remove-me" },
      }),
    );

    const emptyNavigation = json<{
      navigation: NavigationDocument;
    }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${remove.slug}/navigation`,
      }),
    );
    expect(emptyNavigation.navigation.items).toEqual([]);

    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${remove.slug}`,
    });
    expect(deleted.statusCode).toBe(204);
    expect(existsSync(join(dataRoot, "projects", remove.slug))).toBe(false);
    expect(existsSync(join(dataRoot, "projects", keep.slug))).toBe(true);

    const missing = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${remove.slug}`,
    });
    expect(missing.statusCode).toBe(404);

    const invalid = await app.inject({
      method: "DELETE",
      url: "/api/v1/projects/Bad_Slug",
    });
    expect(invalid.statusCode).toBe(400);

    const reserved = await app.inject({
      method: "GET",
      url: "/api/v1/projects/api",
    });
    expect(reserved.statusCode).toBe(400);
  });

  it("reorders and moves pages without renaming files", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);

    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Docs", slug: "reorder-demo" },
      }),
    );

    const first = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Alpha", parentId: null },
      }),
    );
    const second = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Beta", parentId: null },
      }),
    );

    await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${project.slug}/navigation/nodes/${second.id}`,
      payload: { action: "move", parentId: first.id, index: 0 },
    });

    expect(
      readFileSync(
        join(dataRoot, "projects", project.slug, "content", second.file),
        "utf8",
      ),
    ).toContain("# Beta");

    const navigation = json<{ navigation: NavigationDocument }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );
    const root = navigation.navigation.items[0];
    expect(root?.id).toBe(first.id);
    expect(root?.children?.[0]?.id).toBe(second.id);
    expect(root?.children?.[0]?.file).toBe(second.file);
  });

  it("allocates collision suffixes for duplicate filenames", async () => {
    const dataRoot = createDataRoot();
    const app = openApp(dataRoot);
    const project = json<ProjectRecord>(
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { title: "Docs", slug: "collisions" },
      }),
    );

    const first = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Installation", parentId: null },
      }),
    );
    const second = json<DocumentPayload>(
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${project.slug}/documents`,
        payload: { title: "Installation", parentId: null },
      }),
    );

    expect(first.file).toBe("installation.md");
    expect(second.file).toBe("installation-2.md");
  });

  it("converts experimental layouts into flat slug projects", async () => {
    const dataRoot = createDataRoot();
    const projectRoot = join(dataRoot, "projects", "abcdef1234");
    mkdirSync(join(projectRoot, "content"), { recursive: true });
    mkdirSync(join(projectRoot, "assets", "images"), { recursive: true });

    await writeJsonAtomic(join(projectRoot, "lorendoc.json"), {
      id: "abcdef1234",
      title: "Legacy Docs",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await writeJsonAtomic(join(projectRoot, "navigation.json"), {
      schemaVersion: 1,
      items: [
        {
          id: "abcdefghij",
          title: "Introduction",
          slug: "introduction",
          file: "content/introduction.md",
        },
      ],
    });
    writeFileSync(
      join(projectRoot, "content", "introduction.md"),
      "# Introduction\n",
    );

    await convertAllProjects(dataRoot);
    await convertAllProjects(dataRoot);

    const app = openApp(dataRoot);
    const projects = json<{ items: ProjectRecord[] }>(
      await app.inject({ method: "GET", url: "/api/v1/projects" }),
    );
    expect(projects.items).toHaveLength(1);
    const project = projects.items[0];
    expect(project).toBeDefined();
    if (project === undefined) {
      throw new Error("expected converted project");
    }
    expect(isValidProjectSlug(project.slug)).toBe(true);
    expect(project.slug).toBe("legacy-docs");

    const navigation = json<{ navigation: NavigationDocument }>(
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${project.slug}/navigation`,
      }),
    );
    expect(navigation.navigation.schemaVersion).toBe(1);
    const page = navigation.navigation.items[0] as Page | undefined;
    expect(page?.file).toBe("introduction.md");
  });
});
