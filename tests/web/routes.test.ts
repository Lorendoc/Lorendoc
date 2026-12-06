import { describe, expect, it } from "vitest";

import {
  buildEditorPath,
  buildPagePath,
  buildProjectPath,
  parseEditorRoute,
} from "../../src/web/workspace/routes.ts";

describe("editor routes", () => {
  it("parses root, project, and page paths", () => {
    expect(parseEditorRoute("/")).toEqual({ kind: "root" });
    expect(parseEditorRoute("/projects/spreadwing")).toEqual({
      kind: "project",
      projectSlug: "spreadwing",
    });
    expect(parseEditorRoute("/projects/spreadwing/pages/a7m2k9x4bn")).toEqual({
      kind: "page",
      projectSlug: "spreadwing",
      pageId: "a7m2k9x4bn",
    });
    expect(parseEditorRoute("/projects/spreadwing/")).toEqual({
      kind: "project",
      projectSlug: "spreadwing",
    });
  });

  it("keeps unknown paths without forcing a redirect target", () => {
    expect(parseEditorRoute("/viewer/docs")).toEqual({
      kind: "unknown",
      pathname: "/viewer/docs",
    });
  });

  it("builds editor paths from project and page identifiers", () => {
    expect(buildProjectPath("spreadwing")).toBe("/projects/spreadwing");
    expect(buildPagePath("spreadwing", "a7m2k9x4bn")).toBe(
      "/projects/spreadwing/pages/a7m2k9x4bn",
    );
    expect(buildEditorPath(null, null)).toBe("/");
    expect(buildEditorPath("spreadwing", null)).toBe("/projects/spreadwing");
    expect(buildEditorPath("spreadwing", "a7m2k9x4bn")).toBe(
      "/projects/spreadwing/pages/a7m2k9x4bn",
    );
  });
});
