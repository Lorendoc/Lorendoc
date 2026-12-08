import { describe, expect, it } from "vitest";

import { pickActiveHeadingId } from "../../src/web/viewer/scrollspy.ts";

describe("viewer scrollspy", () => {
  const headings = [
    { id: "requirements", top: 100 },
    { id: "quick-start", top: 400 },
    { id: "configuration", top: 800 },
  ];

  it("selects the last heading above the scroll offset", () => {
    expect(pickActiveHeadingId(headings, 450, 1200, 900)).toBe("quick-start");
  });

  it("keeps the last heading near the article end", () => {
    expect(pickActiveHeadingId(headings, 200, 1000, 1000)).toBe(
      "configuration",
    );
  });

  it("returns null without headings", () => {
    expect(pickActiveHeadingId([], 0, 100, 50)).toBeNull();
  });
});
