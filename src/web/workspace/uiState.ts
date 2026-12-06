const WORKSPACE_STORAGE_KEY = "lorendoc.workspace";

export interface ProjectUiState {
  lastPage: string | null;
  expandedPages: string[];
}

export interface WorkspaceUiState {
  lastProject: string | null;
  projects: Record<string, ProjectUiState>;
}

function emptyWorkspaceState(): WorkspaceUiState {
  return {
    lastProject: null,
    projects: {},
  };
}

function emptyProjectState(): ProjectUiState {
  return {
    lastPage: null,
    expandedPages: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseProjectState(value: unknown): ProjectUiState | null {
  if (!isRecord(value)) {
    return null;
  }

  const lastPage =
    typeof value.lastPage === "string"
      ? value.lastPage
      : value.lastPage === null
        ? null
        : null;

  const expandedPages = Array.isArray(value.expandedPages)
    ? value.expandedPages.filter(
        (item): item is string => typeof item === "string",
      )
    : [];

  return {
    lastPage: typeof lastPage === "string" ? lastPage : null,
    expandedPages,
  };
}

function parseWorkspaceState(raw: string): WorkspaceUiState {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) {
      return emptyWorkspaceState();
    }

    const projects: Record<string, ProjectUiState> = {};
    if (isRecord(parsed.projects)) {
      for (const [slug, projectValue] of Object.entries(parsed.projects)) {
        const projectState = parseProjectState(projectValue);
        if (projectState !== null) {
          projects[slug] = projectState;
        }
      }
    }

    return {
      lastProject:
        typeof parsed.lastProject === "string" ? parsed.lastProject : null,
      projects,
    };
  } catch {
    return emptyWorkspaceState();
  }
}

function legacyExpandedKey(projectSlug: string): string {
  return `lorendoc.nav.expanded.${projectSlug}`;
}

function readLegacyExpandedPages(projectSlug: string): string[] | null {
  const raw = window.localStorage.getItem(legacyExpandedKey(projectSlug));
  if (raw === null) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return null;
    }
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return null;
  }
}

export function loadWorkspaceUiState(): WorkspaceUiState {
  const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
  if (raw === null) {
    return emptyWorkspaceState();
  }

  return parseWorkspaceState(raw);
}

export function saveWorkspaceUiState(state: WorkspaceUiState): void {
  window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
}

export function getProjectUiState(
  state: WorkspaceUiState,
  projectSlug: string,
): ProjectUiState {
  const existing = state.projects[projectSlug];
  if (existing !== undefined) {
    return existing;
  }

  const legacyExpanded = readLegacyExpandedPages(projectSlug);
  if (legacyExpanded !== null) {
    return {
      lastPage: null,
      expandedPages: legacyExpanded,
    };
  }

  return emptyProjectState();
}

export function rememberActiveProject(
  state: WorkspaceUiState,
  projectSlug: string,
): WorkspaceUiState {
  return {
    ...state,
    lastProject: projectSlug,
    projects: {
      ...state.projects,
      [projectSlug]: getProjectUiState(state, projectSlug),
    },
  };
}

export function rememberActivePage(
  state: WorkspaceUiState,
  projectSlug: string,
  pageId: string | null,
): WorkspaceUiState {
  const current = getProjectUiState(state, projectSlug);
  return {
    lastProject: projectSlug,
    projects: {
      ...state.projects,
      [projectSlug]: {
        ...current,
        lastPage: pageId,
      },
    },
  };
}

export function rememberExpandedPages(
  state: WorkspaceUiState,
  projectSlug: string,
  expandedPages: string[],
): WorkspaceUiState {
  const current = getProjectUiState(state, projectSlug);
  return {
    ...state,
    projects: {
      ...state.projects,
      [projectSlug]: {
        ...current,
        expandedPages,
      },
    },
  };
}

export function removeProjectUiState(
  state: WorkspaceUiState,
  projectSlug: string,
): WorkspaceUiState {
  const projects = Object.fromEntries(
    Object.entries(state.projects).filter(([slug]) => slug !== projectSlug),
  );

  return {
    lastProject: state.lastProject === projectSlug ? null : state.lastProject,
    projects,
  };
}

export function renameProjectUiState(
  state: WorkspaceUiState,
  fromSlug: string,
  toSlug: string,
): WorkspaceUiState {
  if (fromSlug === toSlug) {
    return state;
  }

  const existing = state.projects[fromSlug];
  const projects = Object.fromEntries(
    Object.entries(state.projects).filter(([slug]) => slug !== fromSlug),
  );

  if (existing !== undefined) {
    projects[toSlug] = existing;
  }

  return {
    lastProject: state.lastProject === fromSlug ? toSlug : state.lastProject,
    projects,
  };
}

export function resolveStartupProjectSlug(
  projectSlugs: string[],
  lastProject: string | null,
): string | null {
  if (projectSlugs.length === 0) {
    return null;
  }

  if (lastProject !== null && projectSlugs.includes(lastProject)) {
    return lastProject;
  }

  return projectSlugs[0] ?? null;
}
