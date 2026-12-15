import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BuildExportPanel } from "../../src/web/components/BuildExportPanel.tsx";
import { FolderExportDialog } from "../../src/web/components/FolderExportDialog.tsx";
import type { BuildReportPayload } from "../../src/web/client/api.ts";

const noop = (): void => undefined;

function baseReport(
  overrides: Partial<BuildReportPayload> = {},
): BuildReportPayload {
  return {
    projectSlug: "fireroute",
    projectTitle: "Fireroute",
    status: "success",
    state: "completed",
    pageCount: 12,
    assetCount: 8,
    durationMs: 800,
    sizeBytes: 480 * 1024,
    outputDirectory: "data/builds/fireroute/",
    warnings: [],
    errors: [],
    hasPreviousBuild: true,
    finishedAt: "2026-12-09T22:40:00.000Z",
    buildAvailable: true,
    freshness: "up_to_date",
    lastSuccessfulBuild: {
      builtAt: "2026-12-09T22:40:00.000Z",
      durationMs: 800,
      pageCount: 12,
      assetCount: 8,
      sizeBytes: 480 * 1024,
      warnings: [],
      sourceHash: "abc",
    },
    lastBuildAttempt: {
      status: "success",
      startedAt: "2026-12-09T22:39:59.000Z",
      finishedAt: "2026-12-09T22:40:00.000Z",
      durationMs: 800,
    },
    ...overrides,
  };
}

const panelDefaults = {
  projectTitle: "Fireroute",
  projectSlug: "fireroute",
  hasUnsavedChanges: false,
  folderExportBusy: false,
  folderExportMessage: null as string | null,
  onBackToEditor: noop,
  onBuild: noop,
  onPreviewBuild: noop,
  onDownloadZip: noop,
  onExportFolder: noop,
  onCopyPath: noop,
};

describe("BuildExportPanel", () => {
  it("renders the no builds yet state", () => {
    const html = renderToStaticMarkup(
      createElement(BuildExportPanel, {
        ...panelDefaults,
        phase: "ready",
        report: baseReport({
          status: "failed",
          state: "not_built",
          buildAvailable: false,
          freshness: "not_built",
          lastSuccessfulBuild: null,
          lastBuildAttempt: null,
          hasPreviousBuild: false,
          pageCount: 0,
          assetCount: 0,
          durationMs: 0,
        }),
        result: null,
      }),
    );

    expect(html).toContain("Build &amp; Export");
    expect(html).toContain("Manage your static documentation website.");
    expect(html).toContain("← Editor");
    expect(html).toContain("No builds yet");
    expect(html).toContain("Build project");
    expect(html).toContain("Download ZIP");
    expect(html).toContain("Export to folder");
    expect(html).not.toContain("dialog-backdrop");
  });

  it("renders up to date metadata and export actions", () => {
    const html = renderToStaticMarkup(
      createElement(BuildExportPanel, {
        ...panelDefaults,
        phase: "completed",
        report: baseReport(),
        result: baseReport(),
      }),
    );

    expect(html).toContain("Up to date");
    expect(html).toContain("Build successful");
    expect(html).toContain("12");
    expect(html).toContain("8");
    expect(html).toContain("Assets");
    expect(html).toContain("Preview build");
    expect(html).toContain("Rebuild");
    expect(html).toContain("data/builds/fireroute/");
  });

  it("renders outdated and failed messaging", () => {
    const outdated = renderToStaticMarkup(
      createElement(BuildExportPanel, {
        ...panelDefaults,
        phase: "completed",
        report: baseReport({ freshness: "outdated" }),
        result: baseReport({ freshness: "outdated" }),
        hasUnsavedChanges: true,
      }),
    );
    expect(outdated).toContain("Outdated");
    expect(outdated).toContain(
      "Documentation has changed since the last build.",
    );
    expect(outdated).toContain("unsaved editor changes");

    const failed = renderToStaticMarkup(
      createElement(BuildExportPanel, {
        ...panelDefaults,
        phase: "failed",
        report: baseReport({
          freshness: "outdated",
          state: "failed",
          status: "failed",
          lastBuildAttempt: {
            status: "failed",
            startedAt: "2026-12-10T00:15:00.000Z",
            finishedAt: "2026-12-10T00:15:01.000Z",
            errors: [
              {
                severity: "error",
                code: "EMPTY_PROJECT",
                message: "Cannot build an empty project",
              },
            ],
          },
        }),
        result: {
          projectSlug: "fireroute",
          projectTitle: "Fireroute",
          status: "failed",
          pageCount: 0,
          assetCount: 0,
          durationMs: 10,
          outputDirectory: "data/builds/fireroute/",
          warnings: [],
          errors: [
            {
              severity: "error",
              code: "EMPTY_PROJECT",
              message: "Cannot build an empty project",
            },
          ],
          hasPreviousBuild: true,
          finishedAt: "2026-12-10T00:15:01.000Z",
        },
      }),
    );
    expect(failed).toContain("Latest build failed");
    expect(failed).toContain("Previous successful build is still available");
    expect(failed).toContain("EMPTY_PROJECT");
  });

  it("renders building state without hiding previous build", () => {
    const html = renderToStaticMarkup(
      createElement(BuildExportPanel, {
        ...panelDefaults,
        phase: "building",
        report: baseReport(),
        result: null,
      }),
    );
    expect(html).toContain("Building documentation...");
    expect(html).toContain("Last successful build");
  });
});

describe("FolderExportDialog", () => {
  it("shows a single replace warning without duplicating the error", () => {
    const html = renderToStaticMarkup(
      createElement(FolderExportDialog, {
        open: true,
        projectSlug: "fireroute",
        busy: false,
        confirmReplace: true,
        errorMessage:
          "Destination already exists. Replace the previous export?",
        onCancel: noop,
        onExport: noop,
        onConfirmReplace: noop,
      }),
    );

    const warning = "Destination already exists. Replace the previous export?";
    expect(html).toContain(warning);
    expect(html).toContain("data/exports/fireroute/");
    expect(html).toContain("Replace and export");
    expect(html.split(warning).length - 1).toBe(1);
  });
});
