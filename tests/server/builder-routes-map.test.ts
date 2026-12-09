import { describe, expect, it } from "vitest";

import { generateRouteMap } from "../../src/service/builder/routes-map.js";
import type { Page } from "../../src/service/navigation/types.js";

const sample: Page[] = [
  {
    id: "a7m2k9x4bn",
    title: "Introduction",
    slug: "introduction",
    file: "introduction.md",
  },
  {
    id: "b8n3q6w2rv",
    title: "Getting Started",
    slug: "getting-started",
    file: "getting-started.md",
    children: [
      {
        id: "c9m4k7s2xh",
        title: "Installation",
        slug: "installation",
        file: "installation.md",
        children: [
          {
            id: "d2k8m4n7rv",
            title: "Docker",
            slug: "docker",
            file: "docker.md",
          },
        ],
      },
    ],
  },
];

describe("builder route map", () => {
  it("generates nested clean routes", () => {
    const { routes, errors } = generateRouteMap(sample);
    expect(errors).toEqual([]);
    expect(routes.map((route) => route.url)).toEqual([
      "/introduction/",
      "/getting-started/",
      "/getting-started/installation/",
      "/getting-started/installation/docker/",
    ]);
    expect(routes.at(-1)?.outputFile).toBe(
      "getting-started/installation/docker/index.html",
    );
  });

  it("detects reserved top-level slugs", () => {
    const { errors } = generateRouteMap([
      {
        id: "aaaaaaaaaa",
        title: "Assets",
        slug: "assets",
        file: "assets.md",
      },
    ]);
    expect(errors.some((item) => item.code === "INVALID_ROUTE")).toBe(true);
  });

  it("detects route collisions", () => {
    const { errors } = generateRouteMap([
      {
        id: "aaaaaaaaaa",
        title: "One",
        slug: "same",
        file: "one.md",
      },
      {
        id: "bbbbbbbbbb",
        title: "Two",
        slug: "same",
        file: "two.md",
      },
    ]);
    expect(errors.some((item) => item.code === "ROUTE_COLLISION")).toBe(true);
  });
});
