import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BuildDialog } from "../../src/web/components/BuildDialog.tsx";

describe("BuildDialog", () => {
  it("renders the ready state", () => {
    const html = renderToStaticMarkup(
      createElement(BuildDialog, {
        open: true,
        projectTitle: "Fireroute",
        outputDirectory: "data/builds/fireroute/",
        phase: "ready",
        result: null,
        onClose: () => undefined,
        onBuild: () => undefined,
        onPreviewBuild: () => undefined,
      }),
    );

    expect(html).toContain("Build documentation");
    expect(html).toContain("Fireroute");
    expect(html).toContain("Clean URLs");
    expect(html).toContain("data/builds/fireroute/");
    expect(html).toContain("Build project");
  });

  it("renders building and completed states", () => {
    const building = renderToStaticMarkup(
      createElement(BuildDialog, {
        open: true,
        projectTitle: "Fireroute",
        outputDirectory: "data/builds/fireroute/",
        phase: "building",
        result: null,
        onClose: () => undefined,
        onBuild: () => undefined,
        onPreviewBuild: () => undefined,
      }),
    );
    expect(building).toContain("Building documentation...");

    const completed = renderToStaticMarkup(
      createElement(BuildDialog, {
        open: true,
        projectTitle: "Fireroute",
        outputDirectory: "data/builds/fireroute/",
        phase: "completed",
        result: {
          projectSlug: "fireroute",
          projectTitle: "Fireroute",
          status: "success",
          pageCount: 12,
          assetCount: 8,
          durationMs: 1200,
          outputDirectory: "data/builds/fireroute/",
          warnings: [],
          errors: [],
          hasPreviousBuild: true,
          finishedAt: new Date().toISOString(),
        },
        onClose: () => undefined,
        onBuild: () => undefined,
        onPreviewBuild: () => undefined,
      }),
    );
    expect(completed).toContain("Build completed successfully");
    expect(completed).toContain("Preview build");
    expect(completed).toContain("12");
  });

  it("preserves previous build messaging on failure", () => {
    const html = renderToStaticMarkup(
      createElement(BuildDialog, {
        open: true,
        projectTitle: "Fireroute",
        outputDirectory: "data/builds/fireroute/",
        phase: "failed",
        result: {
          projectSlug: "fireroute",
          projectTitle: "Fireroute",
          status: "failed",
          pageCount: 0,
          assetCount: 0,
          durationMs: 100,
          outputDirectory: "data/builds/fireroute/",
          warnings: [],
          errors: [
            {
              severity: "error",
              code: "MISSING_ASSET",
              message: "Image dashboard.png could not be found.",
              sourceFile: "installation.md",
              line: 24,
            },
          ],
          hasPreviousBuild: true,
          finishedAt: new Date().toISOString(),
        },
        onClose: () => undefined,
        onBuild: () => undefined,
        onPreviewBuild: () => undefined,
      }),
    );

    expect(html).toContain("Build failed");
    expect(html).toContain("MISSING_ASSET");
    expect(html).toContain("Previous successful build is preserved.");
    expect(html).toContain("Try again");
  });
});
