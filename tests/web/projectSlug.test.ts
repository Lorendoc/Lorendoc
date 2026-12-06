import { describe, expect, it } from "vitest";

import {
  isValidProjectSlug,
  projectAccentColor,
  projectInitials,
  validateProjectSlug,
  validateProjectTitle,
} from "../../src/web/projectSlug.ts";
import { slugify } from "../../src/web/slugify.ts";

describe("project slug helpers", () => {
  it("validates titles and slugs", () => {
    expect(validateProjectTitle("")).toBe("Project name is required");
    expect(validateProjectTitle("Docs")).toBeNull();
    expect(validateProjectSlug("")).toBe("Project slug is required");
    expect(validateProjectSlug("Bad_Slug")).toBe(
      "Use lowercase letters, numbers, and hyphens only",
    );
    expect(validateProjectSlug("api")).toBe("This slug is reserved");
    expect(validateProjectSlug("spreadwing")).toBeNull();
    expect(isValidProjectSlug("spreadwing")).toBe(true);
  });

  it("builds initials and stable accent colors", () => {
    expect(projectInitials("SpreadWing Docs")).toBe("SD");
    expect(projectInitials("Lorendoc")).toBe("LO");
    expect(projectAccentColor("spreadwing")).toBe(
      projectAccentColor("spreadwing"),
    );
  });

  it("slugifies unicode titles for create dialog defaults", () => {
    expect(slugify("SpreadWing Documentation")).toBe(
      "spreadwing-documentation",
    );
    expect(slugify("Документация проекта")).toBe("dokumentatsiia-proekta");
  });
});
