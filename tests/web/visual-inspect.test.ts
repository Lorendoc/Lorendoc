import { describe, expect, it } from "vitest";

import {
  parseLorendocImageAlt,
  serializeLorendocImageAlt,
} from "../../src/web/editor/visual/imageSize.ts";
import {
  formatCustomAnchorSuffix,
  isValidAnchorId,
  stripCustomAnchorSuffix,
} from "../../src/web/editor/visual/anchors.ts";
import {
  loadEditorModePreference,
  parseStoredEditorMode,
} from "../../src/web/editor/visual/mode.ts";

describe("image size helpers", () => {
  it("parses and serializes Lorendoc size suffixes", () => {
    expect(parseLorendocImageAlt("Dashboard|320")).toEqual({
      alt: "Dashboard",
      width: 320,
      height: null,
    });
    expect(parseLorendocImageAlt("Box|200x100")).toEqual({
      alt: "Box",
      width: 200,
      height: 100,
    });
    expect(
      serializeLorendocImageAlt({ alt: "Wide", width: 320, height: null }),
    ).toBe("Wide|320");
  });
});

describe("custom anchors", () => {
  it("strips and formats custom anchors", () => {
    expect(
      stripCustomAnchorSuffix("Installation {#installation-guide}"),
    ).toEqual({
      text: "Installation",
      customAnchor: "installation-guide",
      invalid: false,
    });
    expect(isValidAnchorId("installation-guide")).toBe(true);
    expect(formatCustomAnchorSuffix("installation-guide")).toBe(
      " {#installation-guide}",
    );
  });
});

describe("editor mode preferences", () => {
  it("migrates edit to source and defaults to visual", () => {
    for (const previousMode of ["edit", "source", "split"]) {
      expect(parseStoredEditorMode(previousMode)).toBe("preview");
    }
    expect(parseStoredEditorMode(null)).toBe(null);

    const memory = new Map<string, string>();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem(key: string): string | null {
            return memory.get(key) ?? null;
          },
          setItem(key: string, value: string): void {
            memory.set(key, value);
          },
        },
      },
    });
    expect(loadEditorModePreference()).toBe("visual");
    memory.set("lorendoc.editor.mode", "edit");
    expect(loadEditorModePreference()).toBe("preview");
    Reflect.deleteProperty(globalThis, "window");
  });
});
