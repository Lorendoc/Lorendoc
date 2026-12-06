import { describe, expect, it } from "vitest";

import {
  SHORT_ID_ALPHABET,
  SHORT_ID_LENGTH,
  createShortId,
  createUniqueShortId,
  isShortId,
  isValidProjectSlug,
} from "../../src/service/storage/ids.js";
import { slugify } from "../../src/service/storage/fs.js";

describe("short ids", () => {
  it("creates ids with the expected alphabet and length", () => {
    for (let index = 0; index < 20; index += 1) {
      const id = createShortId();
      expect(id).toHaveLength(SHORT_ID_LENGTH);
      expect(isShortId(id)).toBe(true);
      expect(
        Array.from(id).every((character) =>
          SHORT_ID_ALPHABET.includes(character),
        ),
      ).toBe(true);
    }
  });

  it("retries when an id already exists", async () => {
    const first = createShortId();
    const seen = new Set<string>([first]);
    let calls = 0;

    const unique = await createUniqueShortId((candidate) => {
      calls += 1;
      if (seen.has(candidate)) {
        return true;
      }
      seen.add(candidate);
      return false;
    });

    expect(unique).not.toBe(first);
    expect(calls).toBeGreaterThan(0);
    expect(isShortId(unique)).toBe(true);
  });
});

describe("project slugs", () => {
  it("validates slug shape and reserved names", () => {
    expect(isValidProjectSlug("spreadwing")).toBe(true);
    expect(isValidProjectSlug("internal-documentation")).toBe(true);
    expect(isValidProjectSlug("CON")).toBe(false);
    expect(isValidProjectSlug("con")).toBe(false);
    expect(isValidProjectSlug("Bad_Slug")).toBe(false);
  });

  it("transliterates unicode titles with shared slugify", () => {
    expect(slugify("SpreadWing Documentation")).toBe(
      "spreadwing-documentation",
    );
    expect(slugify("Документация проекта")).toBe("dokumentatsiia-proekta");
    expect(slugify("Внутрішня документація")).toBe(
      "vnutrishnia-dokumentatsiia",
    );
  });
});
