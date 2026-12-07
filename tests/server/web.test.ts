import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { buildApp } from "../../src/service/app.js";

const openApps: ReturnType<typeof buildApp>[] = [];
const temporaryRoots: string[] = [];

function createWebBuild(): string {
  const root = mkdtempSync(join(tmpdir(), "lorendoc-web-"));
  const assets = join(root, "assets");

  mkdirSync(assets);
  writeFileSync(join(root, "index.html"), "<main>Lorendoc web build</main>");
  writeFileSync(join(assets, "app.js"), "globalThis.Lorendoc = true;");
  writeFileSync(join(root, ".env"), "SECRET=must-not-be-served");
  temporaryRoots.push(root);

  return root;
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
  temporaryRoots.splice(0).forEach((root) => {
    rmSync(root, { force: true, recursive: true });
  });
});

describe("production web application", () => {
  it("fails startup when the web build is missing", () => {
    expect(() =>
      buildApp({ webRoot: join(tmpdir(), "lorendoc-missing-web-build") }),
    ).toThrow("Lorendoc web build is missing");
  });

  it("serves the application entry point and static assets", async () => {
    const app = buildApp({ webRoot: createWebBuild() });
    openApps.push(app);

    const entryResponse = await app.inject({
      method: "GET",
      url: "/",
    });
    const assetResponse = await app.inject({
      method: "GET",
      url: "/assets/app.js",
    });

    expect(entryResponse.statusCode).toBe(200);
    expect(entryResponse.body).toContain("Lorendoc web build");
    expect(assetResponse.statusCode).toBe(200);
    expect(assetResponse.body).toContain("Lorendoc");
  });

  it("uses the entry point as the browser navigation fallback", async () => {
    const app = buildApp({ webRoot: createWebBuild() });
    openApps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/projects/example",
      headers: {
        accept: "text/html",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("Lorendoc web build");
  });

  it("does not mask unknown API routes with the web application", async () => {
    const app = buildApp({ webRoot: createWebBuild() });
    openApps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/missing",
      headers: {
        accept: "text/html",
      },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "NOT_FOUND",
      },
    });
    expect(response.body).not.toContain("Lorendoc web build");
  });

  it("does not serve dotfiles from the web build", async () => {
    const app = buildApp({ webRoot: createWebBuild() });
    openApps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/.env",
    });

    expect(response.statusCode).not.toBe(200);
    expect(response.body).not.toContain("must-not-be-served");
  });
});

describe("development Vite redirect", () => {
  it("redirects browser navigation from the API port to Vite", async () => {
    const app = buildApp();
    openApps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/projects/fireroute/pages/abc",
      headers: {
        accept: "text/html",
      },
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      "http://127.0.0.1:5173/projects/fireroute/pages/abc",
    );
  });

  it("keeps unknown API routes as JSON 404", async () => {
    const app = buildApp();
    openApps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/missing",
      headers: {
        accept: "text/html",
      },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "NOT_FOUND",
      },
    });
  });
});
