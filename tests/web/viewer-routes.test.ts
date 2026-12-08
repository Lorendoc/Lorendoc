import { describe, expect, it } from "vitest";

import {
  buildViewerHref,
  isViewerPath,
  parseViewerRoute,
} from "../../src/web/viewer/routes.ts";
import { parseEditorRoute } from "../../src/web/workspace/routes.ts";

describe("viewer routes", () => {
  it("detects viewer paths without colliding with editor routes", () => {
    expect(isViewerPath("/view/spreadwing")).toBe(true);
    expect(isViewerPath("/projects/spreadwing")).toBe(false);
    expect(parseEditorRoute("/view/spreadwing")).toEqual({
      kind: "unknown",
      pathname: "/view/spreadwing",
    });
  });

  it("parses nested viewer paths", () => {
    expect(
      parseViewerRoute("/view/spreadwing/getting-started/installation"),
    ).toEqual({
      kind: "viewer",
      projectSlug: "spreadwing",
      slugPath: ["getting-started", "installation"],
    });
  });

  it("builds viewer hrefs", () => {
    expect(
      buildViewerHref("spreadwing", ["installation"], "requirements"),
    ).toBe("/view/spreadwing/installation#requirements");
  });
});
