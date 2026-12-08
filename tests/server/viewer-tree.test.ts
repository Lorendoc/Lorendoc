import { describe, expect, it } from "vitest";

import type { Page } from "../../src/service/navigation/types.js";
import {
  buildBreadcrumbs,
  buildPreviousNext,
  buildViewerNavigation,
  findPageBySlugPath,
  walkPagesPreorder,
} from "../../src/service/viewer/tree.js";
import { parseViewerSlugPath } from "../../src/service/viewer/urls.js";

const sample: Page[] = [
  {
    id: "intro",
    title: "Introduction",
    slug: "introduction",
    file: "introduction.md",
  },
  {
    id: "gs",
    title: "Getting Started",
    slug: "getting-started",
    file: "getting-started.md",
    children: [
      {
        id: "install",
        title: "Installation",
        slug: "installation",
        file: "installation.md",
        children: [
          {
            id: "docker",
            title: "Docker",
            slug: "docker",
            file: "docker.md",
          },
          {
            id: "linux",
            title: "Linux",
            slug: "linux",
            file: "linux.md",
          },
        ],
      },
      {
        id: "config",
        title: "Configuration",
        slug: "configuration",
        file: "configuration.md",
      },
    ],
  },
  {
    id: "api",
    title: "API Reference",
    slug: "api-reference",
    file: "api-reference.md",
  },
];

describe("viewer tree helpers", () => {
  it("walks pages in preorder with parents before children", () => {
    expect(walkPagesPreorder(sample).map((entry) => entry.page.id)).toEqual([
      "intro",
      "gs",
      "install",
      "docker",
      "linux",
      "config",
      "api",
    ]);
  });

  it("resolves nested slug paths", () => {
    const match = findPageBySlugPath(sample, [
      "getting-started",
      "installation",
      "docker",
    ]);
    expect(match?.page.id).toBe("docker");
    expect(match?.ancestors.map((page) => page.id)).toEqual(["gs", "install"]);
  });

  it("builds breadcrumbs and previous/next links", () => {
    const match = findPageBySlugPath(sample, [
      "getting-started",
      "installation",
      "docker",
    ]);
    expect(match).toBeDefined();
    if (match === undefined) {
      return;
    }

    const breadcrumbs = buildBreadcrumbs(
      "spreadwing",
      sample,
      match.page,
      match.ancestors,
    );
    expect(breadcrumbs.map((item) => item.title)).toEqual([
      "Getting Started",
      "Installation",
      "Docker",
    ]);

    const { previous, next } = buildPreviousNext(
      "spreadwing",
      sample,
      match.page.id,
    );
    expect(previous?.title).toBe("Installation");
    expect(next?.title).toBe("Linux");
  });

  it("omits previous on the first page and next on the last page", () => {
    expect(buildPreviousNext("docs", sample, "intro").previous).toBeNull();
    expect(buildPreviousNext("docs", sample, "api").next).toBeNull();
  });

  it("builds navigation hrefs without file names", () => {
    const navigation = buildViewerNavigation("spreadwing", sample);
    expect(JSON.stringify(navigation)).not.toContain(".md");
    expect(navigation[1]?.children?.[0]?.href).toBe(
      "/view/spreadwing/getting-started/installation",
    );
  });

  it("parses viewer slug paths safely", () => {
    expect(parseViewerSlugPath("getting-started/installation")).toEqual([
      "getting-started",
      "installation",
    ]);
    expect(parseViewerSlugPath("../secret")).toEqual(["secret"]);
    expect(parseViewerSlugPath("")).toEqual([]);
  });
});
