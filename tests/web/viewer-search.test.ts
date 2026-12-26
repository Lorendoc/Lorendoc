import { describe, expect, it } from "vitest";

import { filterSearchIndex } from "../../src/web/viewer/searchFilter.ts";
import type { ViewerSearchIndex } from "../../src/web/viewer/types.ts";

const index: ViewerSearchIndex = {
  projectSlug: "spreadwing",
  generatedAt: "2026-01-01T00:00:00.000Z",
  entries: [
    {
      pageId: "1",
      title: "Installation",
      slug: "installation",
      breadcrumbs: "Getting Started / Installation",
      href: "/view/spreadwing/getting-started/installation",
      headings: [
        {
          title: "Requirements",
          href: "/view/spreadwing/getting-started/installation#requirements",
        },
        {
          title: "Docker Compose",
          href: "/view/spreadwing/getting-started/installation#docker-compose",
        },
      ],
    },
    {
      pageId: "2",
      title: "Docker",
      slug: "docker",
      breadcrumbs: "Getting Started / Installation / Docker",
      href: "/view/spreadwing/getting-started/installation/docker",
      headings: [],
    },
  ],
};

describe("viewer search filter", () => {
  it("matches page titles, slugs, breadcrumbs, and headings", () => {
    expect(
      filterSearchIndex(index, "installation").map((item) => item.title),
    ).toEqual(["Installation", "Docker"]);
    expect(
      filterSearchIndex(index, "docker").map((item) => item.title),
    ).toEqual(["Docker Compose", "Docker"]);
    expect(filterSearchIndex(index, "requirements")[0]?.href).toContain(
      "#requirements",
    );
  });

  it("returns an empty list for blank queries and misses", () => {
    expect(filterSearchIndex(index, "   ")).toEqual([]);
    expect(filterSearchIndex(index, "zzz")).toEqual([]);
  });

  it("matches canonically equivalent Unicode and limits results in order", () => {
    const example = index.entries[0];
    if (!example) throw Error("Missing search fixture");
    const entries = Array.from({ length: 60 }, (_, position) => ({
      ...example,
      pageId: String(position),
      title: "Café setup",
      headings: [],
    }));
    const found = filterSearchIndex({ ...index, entries }, "CAFE\u0301");
    expect(found).toHaveLength(50);
    expect(found.at(-1)?.key).toBe("page:49");
  });
});
