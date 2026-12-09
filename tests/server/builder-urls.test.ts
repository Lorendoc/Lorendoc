import { describe, expect, it } from "vitest";

import {
  buildCleanUrl,
  buildOutputFile,
  relativeUrl,
  siteRootRelativePath,
} from "../../src/service/builder/urls.js";

describe("builder urls", () => {
  it("builds clean urls with trailing slashes", () => {
    expect(buildCleanUrl([])).toBe("/");
    expect(buildCleanUrl(["introduction"])).toBe("/introduction/");
    expect(buildCleanUrl(["getting-started", "installation", "docker"])).toBe(
      "/getting-started/installation/docker/",
    );
  });

  it("builds nested index.html output paths", () => {
    expect(buildOutputFile([])).toBe("index.html");
    expect(buildOutputFile(["introduction"])).toBe("introduction/index.html");
    expect(buildOutputFile(["getting-started", "installation"])).toBe(
      "getting-started/installation/index.html",
    );
  });

  it("computes portable relative urls from nested pages", () => {
    const from = ["getting-started", "installation", "docker"];
    expect(relativeUrl(from, "/introduction/")).toBe("../../../introduction/");
    expect(relativeUrl(from, "/assets/images/dashboard.png")).toBe(
      "../../../assets/images/dashboard.png",
    );
    expect(relativeUrl(from, "/static/viewer.css")).toBe(
      "../../../static/viewer.css",
    );
    expect(relativeUrl(from, "/getting-started/installation/docker/")).toBe(
      "./",
    );
  });

  it("preserves query and fragment", () => {
    expect(
      relativeUrl(["introduction"], "/getting-started/?x=1#requirements"),
    ).toBe("../getting-started/?x=1#requirements");
  });

  it("never emits windows separators", () => {
    const href = relativeUrl(["a", "b"], "/static/viewer.js");
    expect(href.includes("\\")).toBe(false);
  });

  it("builds search index paths without a leading slash", () => {
    expect(siteRootRelativePath("/getting-started/installation/docker/")).toBe(
      "getting-started/installation/docker/",
    );
    expect(
      siteRootRelativePath("/getting-started/installation/docker/#req"),
    ).toBe("getting-started/installation/docker/#req");
  });
});
