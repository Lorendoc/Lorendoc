import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  getProjectUiState,
  loadWorkspaceUiState,
  rememberActivePage,
  rememberActiveProject,
  rememberExpandedPages,
  removeProjectUiState,
  renameProjectUiState,
  resolveStartupProjectSlug,
  saveWorkspaceUiState,
} from "../../src/web/workspace/uiState.ts";

const memory = new Map<string, string>();

beforeEach(() => {
  memory.clear();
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
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window");
});

describe("workspace UI state", () => {
  it("resolves the startup project from lastProject or the first slug", () => {
    expect(resolveStartupProjectSlug([], "spreadwing")).toBeNull();
    expect(
      resolveStartupProjectSlug(["lorendoc", "spreadwing"], "spreadwing"),
    ).toBe("spreadwing");
    expect(
      resolveStartupProjectSlug(["lorendoc", "spreadwing"], "missing"),
    ).toBe("lorendoc");
  });

  it("stores and restores project-specific page and expanded branches", () => {
    let state = rememberActiveProject(
      { lastProject: null, projects: {} },
      "spreadwing",
    );
    state = rememberActivePage(state, "spreadwing", "page-1");
    state = rememberExpandedPages(state, "spreadwing", ["branch-1"]);
    saveWorkspaceUiState(state);

    const loaded = loadWorkspaceUiState();
    expect(loaded.lastProject).toBe("spreadwing");
    expect(getProjectUiState(loaded, "spreadwing")).toEqual({
      lastPage: "page-1",
      expandedPages: ["branch-1"],
    });
  });

  it("migrates legacy expanded keys and clears deleted project state", () => {
    memory.set("lorendoc.nav.expanded.legacy", JSON.stringify(["old-branch"]));

    const migrated = getProjectUiState(
      { lastProject: null, projects: {} },
      "legacy",
    );
    expect(migrated.expandedPages).toEqual(["old-branch"]);

    const removed = removeProjectUiState(
      {
        lastProject: "legacy",
        projects: {
          legacy: { lastPage: "page-1", expandedPages: ["old-branch"] },
          keep: { lastPage: "page-2", expandedPages: [] },
        },
      },
      "legacy",
    );

    expect(removed.lastProject).toBeNull();
    expect(removed.projects.legacy).toBeUndefined();
    expect(removed.projects.keep?.lastPage).toBe("page-2");
  });

  it("resets damaged workspace JSON", () => {
    memory.set("lorendoc.workspace", "{not-json");
    expect(loadWorkspaceUiState()).toEqual({
      lastProject: null,
      projects: {},
    });
  });

  it("renames project UI state when the project slug changes", () => {
    const renamed = renameProjectUiState(
      {
        lastProject: "fireroute",
        projects: {
          fireroute: { lastPage: "page-1", expandedPages: ["branch-1"] },
        },
      },
      "fireroute",
      "fire-route-docs",
    );

    expect(renamed.lastProject).toBe("fire-route-docs");
    expect(renamed.projects.fireroute).toBeUndefined();
    expect(renamed.projects["fire-route-docs"]).toEqual({
      lastPage: "page-1",
      expandedPages: ["branch-1"],
    });
  });
});
