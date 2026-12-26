import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  EDITOR_THEME_STORAGE_KEY,
  applyEditorTheme,
  clearEditorTheme,
  loadEditorThemePreference,
  parseStoredEditorTheme,
  resolveEditorTheme,
  saveEditorThemePreference,
  toggleEditorTheme,
} from "../../src/web/editor/theme.ts";

const memory = new Map<string, string>();
let prefersDark = true;

beforeEach(() => {
  memory.clear();
  prefersDark = true;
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
        removeItem(key: string): void {
          memory.delete(key);
        },
      },
      matchMedia(query: string): {
        matches: boolean;
        media: string;
        addEventListener: () => void;
        removeEventListener: () => void;
      } {
        return {
          matches:
            query === "(prefers-color-scheme: dark)" ? prefersDark : false,
          media: query,
          addEventListener() {},
          removeEventListener() {},
        };
      },
    },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      documentElement: {
        attributes: new Map<string, string>(),
        style: {
          props: new Map<string, string>(),
          setProperty(name: string, value: string) {
            this.props.set(name, value);
          },
          removeProperty(name: string) {
            this.props.delete(name);
          },
          get colorScheme() {
            return this.props.get("color-scheme") ?? "";
          },
          set colorScheme(value: string) {
            if (value === "") {
              this.props.delete("color-scheme");
            } else {
              this.props.set("color-scheme", value);
            }
          },
        },
        setAttribute(name: string, value: string) {
          this.attributes.set(name, value);
        },
        getAttribute(name: string) {
          return this.attributes.get(name) ?? null;
        },
        removeAttribute(name: string) {
          this.attributes.delete(name);
        },
      },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "document");
});

describe("editor theme preference", () => {
  it("parses light, dark, and system values", () => {
    expect(parseStoredEditorTheme("light")).toBe("light");
    expect(parseStoredEditorTheme("dark")).toBe("dark");
    expect(parseStoredEditorTheme("system")).toBe("system");
    expect(parseStoredEditorTheme(null)).toBe(null);
  });

  it("defaults to system when nothing is stored", () => {
    expect(loadEditorThemePreference()).toBe("system");
  });

  it("resolves system preference against the OS", () => {
    prefersDark = true;
    expect(resolveEditorTheme("system")).toBe("dark");
    prefersDark = false;
    expect(resolveEditorTheme("system")).toBe("light");
    expect(resolveEditorTheme("light")).toBe("light");
    expect(resolveEditorTheme("dark")).toBe("dark");
  });

  it("loads and saves an explicit preference", () => {
    saveEditorThemePreference("light");
    expect(memory.get(EDITOR_THEME_STORAGE_KEY)).toBe("light");
    expect(loadEditorThemePreference()).toBe("light");

    saveEditorThemePreference("system");
    expect(loadEditorThemePreference()).toBe("system");
  });

  it("preserves the legacy two-theme toggle for existing callers", () => {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- compatibility test
    expect(toggleEditorTheme("dark")).toBe("light");
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- compatibility test
    expect(toggleEditorTheme("light")).toBe("dark");
  });

  it("applies and clears data-theme on the document element", () => {
    applyEditorTheme("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");

    applyEditorTheme("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    clearEditorTheme();
    expect(document.documentElement.getAttribute("data-theme")).toBe(null);
  });
});
