import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ViewerDocument } from "../../src/web/viewer/ViewerDocument.tsx";

describe("viewer static rendering", () => {
  it("renders prepared viewer data without browser APIs", () => {
    const html = renderToStaticMarkup(
      createElement(ViewerDocument, {
        project: { title: "Spreadwing", slug: "spreadwing" },
        navigation: [
          {
            id: "gs",
            title: "Getting Started",
            href: "/view/spreadwing/getting-started",
            children: [
              {
                id: "install",
                title: "Installation",
                href: "/view/spreadwing/getting-started/installation",
              },
            ],
          },
        ],
        page: {
          id: "install",
          title: "Installation",
          href: "/view/spreadwing/getting-started/installation",
        },
        articleHtml:
          '<h1 id="installation">Installation</h1><h2 id="requirements">Requirements</h2><p>Node.js</p>',
        headings: [
          { id: "installation", title: "Installation", level: 1 },
          { id: "requirements", title: "Requirements", level: 2 },
          { id: "quick-start", title: "Quick Start", level: 2 },
        ],
        breadcrumbs: [
          {
            title: "Getting Started",
            href: "/view/spreadwing/getting-started",
          },
          {
            title: "Installation",
            href: "/view/spreadwing/getting-started/installation",
          },
        ],
        previous: {
          title: "Getting Started",
          href: "/view/spreadwing/getting-started",
        },
        next: {
          title: "Docker",
          href: "/view/spreadwing/getting-started/installation/docker",
        },
        theme: "dark",
        resolvedTheme: "dark",
        expandedIds: new Set(["gs"]),
        activeHeadingId: "requirements",
        navOpen: false,
        outlineOpen: false,
        onThemeChange: () => undefined,
        onOpenSearch: () => undefined,
        onToggleNav: () => undefined,
        onToggleOutline: () => undefined,
        onToggleExpanded: () => undefined,
        onNavigate: () => undefined,
        onOutlineNavigate: () => undefined,
      }),
    );

    expect(html).toContain("viewer-header");
    expect(html).toContain("viewer-theme-dropdown");
    expect(html).toContain('data-resolved-theme="dark"');
    for (const value of ["system", "light", "dark"]) {
      expect(html).toContain(`data-theme-value="${value}"`);
    }
    expect(html).toContain("Documentation");
    expect(html).toContain("Installation");
    expect(html).toContain("On this page");
    expect(html).toContain("Requirements");
    expect(html).toContain("Previous");
    expect(html).toContain("Next");
    expect(html).toContain('aria-current="page"');
  });
});
