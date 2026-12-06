import { describe, expect, it } from "vitest";

import {
  contentRelativeAssetLink,
  contentRelativePageLink,
  markdownContainsFileLink,
  remapRelativeDocumentLinks,
} from "../../src/service/documents/links.js";

describe("relative markdown links", () => {
  it("formats content-relative page and asset links", () => {
    expect(contentRelativePageLink("installation.md", "#req")).toBe(
      "installation.md#req",
    );
    expect(contentRelativeAssetLink("dashboard.png")).toBe(
      "../assets/images/dashboard.png",
    );
  });

  it("remaps relative links inside a duplicated branch", () => {
    const content = [
      "See [Install](installation.md#setup).",
      "Also ![Dash](../assets/images/dashboard.png).",
      "Keep https://example.com.",
    ].join("\n");

    const remapped = remapRelativeDocumentLinks(
      content,
      new Map([["installation.md", "installation-2.md"]]),
    );

    expect(remapped).toContain("installation-2.md#setup");
    expect(remapped).toContain("../assets/images/dashboard.png");
    expect(remapped).toContain("https://example.com");
  });

  it("detects inbound relative links to a file", () => {
    const content = "Read [Docker](docker.md) next.";
    expect(
      markdownContainsFileLink(
        content,
        "content/installation.md",
        new Set(["docker.md"]),
      ),
    ).toBe(true);
    expect(
      markdownContainsFileLink(
        content,
        "content/installation.md",
        new Set(["configuration.md"]),
      ),
    ).toBe(false);
  });
});
