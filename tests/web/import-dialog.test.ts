import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ImportProjectDialog } from "../../src/web/components/ImportProjectDialog.tsx";

const noop = (): void => undefined;

describe("ImportProjectDialog", () => {
  it("renders the initial drop zone", () => {
    const html = renderToStaticMarkup(
      createElement(ImportProjectDialog, {
        open: true,
        validating: false,
        importing: false,
        preview: null,
        errorMessage: null,
        onClose: noop,
        onValidate: noop,
        onImport: noop,
      }),
    );
    expect(html).toContain("Import project");
    expect(html).toContain("Drop ZIP archive here");
    expect(html).toContain("Select ZIP file");
  });

  it("renders validated preview fields", () => {
    const html = renderToStaticMarkup(
      createElement(ImportProjectDialog, {
        open: true,
        validating: false,
        importing: false,
        preview: {
          importId: "abc",
          archiveName: "fireroute-project.zip",
          projectName: "Fireroute",
          suggestedSlug: "fireroute-imported",
          pageCount: 12,
          assetCount: 8,
          valid: true,
        },
        errorMessage: null,
        onClose: noop,
        onValidate: noop,
        onImport: noop,
      }),
    );
    expect(html).toContain("fireroute-project.zip");
    expect(html).toContain("Valid Lorendoc project");
    expect(html).toContain("Fireroute");
    expect(html).toContain("fireroute-imported");
    expect(html).toContain("12");
    expect(html).toContain("8");
  });

  it("shows slug conflict errors", () => {
    const html = renderToStaticMarkup(
      createElement(ImportProjectDialog, {
        open: true,
        validating: false,
        importing: false,
        preview: {
          importId: "abc",
          archiveName: "fireroute-project.zip",
          projectName: "Fireroute",
          suggestedSlug: "fireroute",
          pageCount: 1,
          assetCount: 0,
          valid: true,
        },
        errorMessage:
          'A project with the slug "fireroute" already exists.\n\nChoose a different project slug.',
        onClose: noop,
        onValidate: noop,
        onImport: noop,
      }),
    );
    expect(html).toContain("already exists");
    expect(html).toContain("Choose a different project slug");
  });
});
