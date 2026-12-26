import { expect, it } from "vitest";
import { parseAppearance } from "../../src/service/projects/appearance.js";

it("normalizes site labels and external links", () => {
  expect(
    parseAppearance({
      title: " Guide ",
      outline: false,
      headerLinks: [{ label: " Support ", url: "https://example.com" }],
    }),
  ).toEqual({
    title: "Guide",
    outline: false,
    headerLinks: [{ label: "Support", url: "https://example.com/" }],
  });
});

it.each([
  { logo: "../outside.png" },
  { favicon: "https://example.com/icon.png" },
  { headerLinks: [{ label: "Link", url: "javascript:alert(1)" }] },
  { baseUrl: "https://example.com/#fragment" },
  { accent: "red" },
  { outline: "false" },
])("rejects invalid appearance values %j", (input) => {
  expect(() => parseAppearance(input)).toThrow("Invalid site setting");
});
