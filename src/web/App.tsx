/* eslint-disable @typescript-eslint/no-confusing-void-expression */
/* eslint-disable @typescript-eslint/unbound-method */
/* eslint-disable react-hooks/refs */
/* eslint-disable react-hooks/immutability */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import lorendocLogo from "./branding/lorendoc-logo.svg?inline";
import { PaneResizeHandle } from "./components/PaneResizeHandle";
import {
  clampSidebarWidth,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
} from "./workspace/sidebarWidth";

import {
  ApiError,
  assetFileUrl,
  buildPreviewUrl,
  commitProjectImport,
  createDocument,
  createProject,
  deleteAsset,
  deleteDocument,
  deleteProject,
  duplicateDocument,
  exportWebsiteFolder,
  getDocument,
  getNavigation,
  getProjectBuild,
  listAssets,
  listProjects,
  moveNode,
  patchDocument,
  patchProject,
  previewDelete,
  projectZipUrl,
  saveDocument,
  startProjectBuild,
  uploadAsset,
  validateProjectImport,
  websiteZipUrl,
  type BuildReportPayload,
  type BuildResultPayload,
  type ImportValidatePayload,
} from "./client/api";
import { revealContainers } from "./content/extensions/initialize";
import {
  BuildExportPanel,
  type BuildExportPhase,
} from "./components/BuildExportPanel";
import { CreateProjectDialog } from "./components/CreateProjectDialog";
import { FolderExportDialog } from "./components/FolderExportDialog";
import { ImportProjectDialog } from "./components/ImportProjectDialog";
import { ProjectSettingsPanel } from "./components/ProjectSettingsPanel";
import { ProjectSwitcher } from "./components/ProjectSwitcher";
import { UnsavedChangesDialog } from "./components/UnsavedChangesDialog";
import { InsertTableMenu } from "./editor/components/InsertTableMenu";
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
  type LinkTarget,
} from "./editor/MarkdownEditor";
import type { InsertionTarget } from "./editor/livePreview/tableFocus";
import { MarkdownPreview } from "./editor/MarkdownPreview";
import {
  applyEditorTheme,
  clearEditorTheme,
  loadEditorThemePreference,
  resolveEditorTheme,
  saveEditorThemePreference,
  systemPrefersDark,
  type EditorTheme,
  type EditorThemePreference,
} from "./editor/theme";
import type { FormatActiveState } from "./editor/commands/format";
import {
  loadEditorModePreference,
  modeLabel,
  saveEditorModePreference,
  type WorkspaceEditorMode,
} from "./editor/visual/mode";
import type {
  AssetSummary,
  DocumentPayload,
  Page,
  ProjectRecord,
} from "./types";
import { buildViewerPathFromPages } from "./viewer/navigationState";
import { buildEditorPath, parseEditorRoute } from "./workspace/routes";
import { sortProjects } from "./workspace/sortProjects";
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
  type WorkspaceUiState,
} from "./workspace/uiState";

type WorkspaceMode = WorkspaceEditorMode;
type SaveState =
  "loading" | "saved" | "unsaved" | "saving" | "failed" | "conflict";
type MainPanel = "editor" | "settings" | "build";

type DraftCreateMode = "root" | "child" | "sibling";

interface DraftCreate {
  mode: DraftCreateMode;
  parentId: string | null;
  afterId?: string;
  title: string;
}

type PendingGuardedAction =
  | { kind: "open"; documentId: string }
  | { kind: "move"; nodeId: string; parentId: string | null; index: number }
  | {
      kind: "reorder";
      nodeId: string;
      parentId: string | null;
      index: number;
    }
  | {
      kind: "switch-project";
      projectSlug: string;
      pageId?: string | null;
      historyMode?: "push" | "replace" | "none";
    }
  | { kind: "create-project"; title: string; slug: string }
  | { kind: "delete-project"; projectSlug: string };

const SIDEBAR_STORAGE_KEY = "lorendoc.sidebar.width";
const SPLIT_STORAGE_KEY = "lorendoc.split.ratio";
const MIN_PREVIEW_SOURCE_WIDTH = 25;
const MAX_PREVIEW_SOURCE_WIDTH = 75;
const MAX_PAGE_DEPTH = 16;
const EDITOR_MODES: WorkspaceMode[] = ["visual", "preview"];

export function App() {
  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const draftContentRef = useRef("");
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const imageTarget = useRef<InsertionTarget | null>(null);
  const [linkTarget, setLinkTarget] = useState<LinkTarget | null>(null);
  const inlineCreateInputRef = useRef<HTMLInputElement | null>(null);
  const projectLoadTokenRef = useRef(0);
  const documentLoadTokenRef = useRef(0);
  const savingSessionRef = useRef<number | null>(null);
  const workspaceStateRef = useRef<WorkspaceUiState>(loadWorkspaceUiState());
  const projectIdRef = useRef<string | null>(null);
  const selectedDocumentIdRef = useRef<string | null>(null);
  const hasUnsavedChangesRef = useRef(false);

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [navigation, setNavigation] = useState<Page[]>([]);
  const [assets, setAssets] = useState<AssetSummary[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(
    null,
  );
  const [selectedDocument, setSelectedDocument] =
    useState<DocumentPayload | null>(null);
  const [draftContent, setDraftContent] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("loading");
  const [statusMessage, setStatusMessage] = useState("Loading workspace...");
  const [mode, setMode] = useState<WorkspaceMode>(() =>
    loadEditorModePreference(),
  );
  const [themePreference, setThemePreference] = useState<EditorThemePreference>(
    () => loadEditorThemePreference(),
  );
  const [imageInsertMenuOpen, setImageInsertMenuOpen] = useState(false);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetPickerQuery, setAssetPickerQuery] = useState("");
  const [activeFormats, setActiveFormats] = useState<FormatActiveState>({
    strong: false,
    emphasis: false,
    strikethrough: false,
    inlineCode: false,
    heading: null,
    bulletList: false,
    orderedList: false,
    taskList: false,
    blockquote: false,
  });
  const resolvedTheme: EditorTheme = resolveEditorTheme(themePreference);
  const themeAction =
    resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  const [buildUnsavedPromptOpen, setBuildUnsavedPromptOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const stored = Number(
      window.localStorage.getItem(SIDEBAR_STORAGE_KEY) ?? "288",
    );
    return Number.isFinite(stored)
      ? clampSidebarWidth(Math.round(stored))
      : 288;
  });
  const [previewSourceWidth, setPreviewSourceWidth] = useState<number>(() => {
    const stored = Number(
      window.localStorage.getItem(SPLIT_STORAGE_KEY) ?? "0.5",
    );
    return Number.isFinite(stored)
      ? Math.min(
          MAX_PREVIEW_SOURCE_WIDTH,
          Math.max(MIN_PREVIEW_SOURCE_WIDTH, Math.round(stored * 100)),
        )
      : 50;
  });
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [expandStorageMissing, setExpandStorageMissing] = useState(true);
  const [showAssets, setShowAssets] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [bootstrapping, setBootstrapping] = useState(true);
  const [projectLoading, setProjectLoading] = useState(false);
  const [pendingAction, setPendingAction] =
    useState<PendingGuardedAction | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [createProjectError, setCreateProjectError] = useState<string | null>(
    null,
  );
  const [draftCreate, setDraftCreate] = useState<DraftCreate | null>(null);
  const [creatingPage, setCreatingPage] = useState(false);
  const [mainPanel, setMainPanel] = useState<MainPanel>("editor");
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsDeleting, setSettingsDeleting] = useState(false);
  const [settingsExporting, setSettingsExporting] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [routeMissing, setRouteMissing] = useState<{
    projectSlug: string;
    pageId?: string;
  } | null>(null);
  const [viewDocsPromptOpen, setViewDocsPromptOpen] = useState(false);
  const [buildPhase, setBuildPhase] = useState<BuildExportPhase>("ready");
  const [buildResult, setBuildResult] = useState<BuildResultPayload | null>(
    null,
  );
  const [buildReport, setBuildReport] = useState<BuildReportPayload | null>(
    null,
  );
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [folderExportBusy, setFolderExportBusy] = useState(false);
  const [folderExportMessage, setFolderExportMessage] = useState<string | null>(
    null,
  );
  const [folderExportError, setFolderExportError] = useState<string | null>(
    null,
  );
  const [folderConfirmReplace, setFolderConfirmReplace] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importValidating, setImportValidating] = useState(false);
  const [importingProject, setImportingProject] = useState(false);
  const [importPreview, setImportPreview] =
    useState<ImportValidatePayload | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [insertTableMenuOpen, setInsertTableMenuOpen] = useState(false);
  const imageInsertMenuRef = useRef<HTMLDivElement | null>(null);

  const hasUnsavedChanges =
    selectedDocument !== null &&
    (saveState === "saving" || draftContent !== selectedDocument.content);
  const activeMode: WorkspaceMode = mode;

  projectIdRef.current = projectId;
  selectedDocumentIdRef.current = selectedDocumentId;
  hasUnsavedChangesRef.current = hasUnsavedChanges;
  draftContentRef.current = draftContent;

  function persistWorkspaceState(next: WorkspaceUiState): void {
    workspaceStateRef.current = next;
    saveWorkspaceUiState(next);
  }

  function loadExpandedForProject(nextProjectId: string | null): void {
    if (nextProjectId === null) {
      setExpandedIds(new Set());
      setExpandStorageMissing(true);
      return;
    }

    const projectState = getProjectUiState(
      workspaceStateRef.current,
      nextProjectId,
    );
    const hasStoredEntry =
      workspaceStateRef.current.projects[nextProjectId] !== undefined ||
      window.localStorage.getItem(`lorendoc.nav.expanded.${nextProjectId}`) !==
        null;
    setExpandedIds(new Set(projectState.expandedPages));
    setExpandStorageMissing(!hasStoredEntry);
  }

  function syncBrowserPath(
    nextProjectId: string | null,
    nextPageId: string | null,
    historyMode: "push" | "replace" | "none" = "push",
  ): void {
    if (historyMode === "none") {
      return;
    }

    const nextPath = buildEditorPath(nextProjectId, nextPageId);
    if (window.location.pathname === nextPath) {
      return;
    }

    if (historyMode === "replace") {
      window.history.replaceState(null, "", nextPath);
      return;
    }

    window.history.pushState(null, "", nextPath);
  }

  const lineCount = useMemo(
    () => (draftContent.length === 0 ? 1 : draftContent.split("\n").length),
    [draftContent],
  );

  const isExpanded = useCallback(
    (pageId: string): boolean => {
      if (expandStorageMissing) {
        return true;
      }
      return expandedIds.has(pageId);
    },
    [expandStorageMissing, expandedIds],
  );

  const persistExpanded = useCallback(
    (next: Set<string>) => {
      if (projectId === null) {
        return;
      }
      persistWorkspaceState(
        rememberExpandedPages(workspaceStateRef.current, projectId, [...next]),
      );
      setExpandStorageMissing(false);
    },
    [projectId],
  );

  const setPageExpanded = useCallback(
    (pageId: string, expanded: boolean) => {
      setExpandedIds((current) => {
        const next = new Set(current);
        if (expanded) {
          next.add(pageId);
        } else {
          next.delete(pageId);
        }
        persistExpanded(next);
        return next;
      });
    },
    [persistExpanded],
  );

  const expandAncestors = useCallback(
    (pageId: string, items: Page[]) => {
      const ancestors = collectAncestorIds(items, pageId);
      if (ancestors.length === 0) {
        return;
      }
      setExpandedIds((current) => {
        const next = new Set(current);
        for (const id of ancestors) {
          next.add(id);
        }
        persistExpanded(next);
        return next;
      });
    },
    [persistExpanded],
  );

  useEffect(() => {
    saveEditorModePreference(mode);
  }, [mode]);

  function updateDraft(markdown: string): void {
    draftContentRef.current = markdown;
    setDraftContent(markdown);
    if (selectedDocument === null) {
      return;
    }
    // Undo can return to the previous revision while a different one is in flight.
    const saving = savingSessionRef.current === documentLoadTokenRef.current;
    const dirty = markdown !== selectedDocument.content;
    hasUnsavedChangesRef.current = saving || dirty;
    if (!saving) {
      setSaveState(dirty ? "unsaved" : "saved");
    }
  }

  function flushActiveEditor(): string {
    const markdown =
      editorRef.current?.getMarkdown() ?? draftContentRef.current;
    if (markdown !== draftContentRef.current) {
      updateDraft(markdown);
    }
    return markdown;
  }

  function requestModeChange(nextMode: WorkspaceMode): void {
    if (nextMode !== mode) editorRef.current?.removeEmptyLinks();
    flushActiveEditor();
    setShowAssets(false);
    setMainPanel("editor");
    setMode(nextMode);
  }

  function resolveImageSrc(markdownSrc: string): string {
    if (projectId === null || /^https?:\/\//iu.test(markdownSrc)) {
      return markdownSrc;
    }
    const fileName = markdownSrc.split("/").pop();
    if (fileName === undefined || fileName.length === 0) {
      return markdownSrc;
    }
    return assetFileUrl(projectId, fileName);
  }

  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    window.localStorage.setItem(
      SPLIT_STORAGE_KEY,
      String(previewSourceWidth / 100),
    );
  }, [previewSourceWidth]);

  useEffect(() => {
    const applyResolved = (): void => {
      applyEditorTheme(
        resolveEditorTheme(themePreference, systemPrefersDark()),
      );
    };
    applyResolved();
    if (themePreference !== "system") {
      return undefined;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => {
      applyResolved();
    };
    media.addEventListener("change", onChange);
    return () => {
      media.removeEventListener("change", onChange);
    };
  }, [themePreference]);

  useEffect(() => {
    return () => {
      clearEditorTheme();
    };
  }, []);

  useEffect(() => {
    if (!imageInsertMenuOpen) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (
        imageInsertMenuRef.current !== null &&
        !imageInsertMenuRef.current.contains(target)
      ) {
        setImageInsertMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [imageInsertMenuOpen]);

  useEffect(() => {
    if (selectedDocument === null) {
      return undefined;
    }
    const syncFormats = (): void => {
      const next = editorRef.current?.getActiveFormats();
      if (next !== undefined) {
        setActiveFormats(next);
      }
    };
    syncFormats();
    const timer = window.setInterval(syncFormats, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [activeMode, selectedDocument, draftContent, cursor]);

  const draftCreateSessionKey =
    draftCreate === null
      ? null
      : `${draftCreate.mode}:${draftCreate.parentId ?? ""}:${draftCreate.afterId ?? ""}`;

  useEffect(() => {
    if (draftCreateSessionKey === null) {
      return undefined;
    }
    inlineCreateInputRef.current?.focus();
    inlineCreateInputRef.current?.select();
    const cancel = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.isComposing && !creatingPage) {
        event.preventDefault();
        setDraftCreate(null);
      }
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [draftCreateSessionKey, creatingPage]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges) {
        return;
      }

      event.preventDefault();
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [hasUnsavedChanges]);

  useEffect(() => {
    void bootstrap();
    // The workspace bootstrap intentionally runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onPopState(): void {
      void handleRouteChange("none");
    }

    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function bootstrap(): Promise<void> {
    setBootstrapping(true);

    try {
      const projectList = sortProjects(await listProjects());
      setProjects(projectList);
      await resolveInitialRoute(projectList);
    } catch (error) {
      setStatusMessage(getErrorMessage(error));
      setSaveState("failed");
    } finally {
      setBootstrapping(false);
    }
  }

  async function resolveInitialRoute(
    projectList: ProjectRecord[],
  ): Promise<void> {
    const route = parseEditorRoute(window.location.pathname);

    if (route.kind === "project" || route.kind === "page") {
      const matched = projectList.find(
        (item) => item.slug === route.projectSlug,
      );
      if (matched === undefined) {
        setRouteMissing({
          projectSlug: route.projectSlug,
          ...(route.kind === "page" ? { pageId: route.pageId } : {}),
        });
        setProjectId(null);
        setProject(null);
        setNavigation([]);
        setAssets([]);
        setSelectedDocumentId(null);
        setSelectedDocument(null);
        setDraftContent("");
        setSaveState("saved");
        setStatusMessage("Project not found.");
        return;
      }

      setRouteMissing(null);
      await selectProject(
        matched.slug,
        route.kind === "page" ? route.pageId : undefined,
        "replace",
      );
      return;
    }

    if (projectList.length === 0) {
      setRouteMissing(null);
      setProjectId(null);
      setProject(null);
      setNavigation([]);
      setAssets([]);
      setSelectedDocumentId(null);
      setSelectedDocument(null);
      setDraftContent("");
      setSaveState("saved");
      setStatusMessage("Create your first documentation project to begin.");
      syncBrowserPath(null, null, "replace");
      return;
    }

    const startupSlug = resolveStartupProjectSlug(
      projectList.map((item) => item.slug),
      workspaceStateRef.current.lastProject,
    );

    if (startupSlug === null) {
      return;
    }

    setRouteMissing(null);
    await selectProject(startupSlug, undefined, "replace");
  }

  async function handleRouteChange(
    historyMode: "push" | "replace" | "none",
  ): Promise<void> {
    const route = parseEditorRoute(window.location.pathname);

    if (route.kind === "root") {
      if (projects.length === 0) {
        return;
      }
      const startupSlug = resolveStartupProjectSlug(
        sortProjects(projects).map((item) => item.slug),
        workspaceStateRef.current.lastProject,
      );
      if (startupSlug !== null) {
        requestProjectSwitch(startupSlug, undefined, "replace");
      }
      return;
    }

    if (route.kind !== "project" && route.kind !== "page") {
      setStatusMessage("Unknown editor route.");
      return;
    }

    const matched = projects.find((item) => item.slug === route.projectSlug);
    if (matched === undefined) {
      if (hasUnsavedChangesRef.current && historyMode === "none") {
        syncBrowserPath(
          projectIdRef.current,
          selectedDocumentIdRef.current,
          "replace",
        );
        queueGuardedAction({
          kind: "switch-project",
          projectSlug: route.projectSlug,
          pageId: route.kind === "page" ? route.pageId : null,
          historyMode: "replace",
        });
        return;
      }

      setRouteMissing({
        projectSlug: route.projectSlug,
        ...(route.kind === "page" ? { pageId: route.pageId } : {}),
      });
      setProjectId(null);
      setProject(null);
      setNavigation([]);
      setAssets([]);
      setSelectedDocumentId(null);
      setSelectedDocument(null);
      setDraftContent("");
      setMainPanel("editor");
      setSaveState("saved");
      setStatusMessage("Project not found.");
      return;
    }

    const targetPageId = route.kind === "page" ? route.pageId : null;
    if (
      projectIdRef.current === matched.slug &&
      (targetPageId === null || targetPageId === selectedDocumentIdRef.current)
    ) {
      if (targetPageId === null && selectedDocumentIdRef.current !== null) {
        syncBrowserPath(matched.slug, selectedDocumentIdRef.current, "replace");
      }
      return;
    }

    if (projectIdRef.current === matched.slug && targetPageId !== null) {
      if (hasUnsavedChangesRef.current) {
        if (historyMode === "none") {
          syncBrowserPath(
            projectIdRef.current,
            selectedDocumentIdRef.current,
            "replace",
          );
        }
        queueGuardedAction({
          kind: "open",
          documentId: targetPageId,
        });
        return;
      }
      await openDocument(matched.slug, targetPageId);
      syncBrowserPath(matched.slug, targetPageId, historyMode);
      return;
    }

    requestProjectSwitch(
      matched.slug,
      targetPageId,
      historyMode === "none" ? "none" : historyMode,
    );
  }

  function requestProjectSwitch(
    nextProjectId: string,
    pageId?: string | null,
    historyMode: "push" | "replace" | "none" = "push",
  ): void {
    if (nextProjectId === projectIdRef.current && pageId === undefined) {
      return;
    }

    if (hasUnsavedChangesRef.current) {
      if (historyMode === "none") {
        syncBrowserPath(
          projectIdRef.current,
          selectedDocumentIdRef.current,
          "replace",
        );
      }
      queueGuardedAction({
        kind: "switch-project",
        projectSlug: nextProjectId,
        ...(pageId === undefined ? {} : { pageId }),
        historyMode,
      });
      return;
    }

    void selectProject(nextProjectId, pageId, historyMode);
  }

  async function selectProject(
    nextProjectId: string,
    preferredPageId?: string | null,
    historyMode: "push" | "replace" | "none" = "push",
  ): Promise<void> {
    const loadToken = projectLoadTokenRef.current + 1;
    projectLoadTokenRef.current = loadToken;
    setProjectLoading(true);
    setDraftCreate(null);
    setMenuOpenId(null);
    setShowAssets(false);
    setMainPanel("editor");
    setSettingsError(null);
    setRouteMissing(null);

    try {
      const [navigationResponse, assetItems] = await Promise.all([
        getNavigation(nextProjectId),
        listAssets(nextProjectId),
      ]);

      if (loadToken !== projectLoadTokenRef.current) {
        return;
      }

      loadExpandedForProject(nextProjectId);
      projectIdRef.current = nextProjectId;
      setProjectId(nextProjectId);
      setProject(navigationResponse.project);
      setNavigation(navigationResponse.navigation.items);
      setAssets(assetItems);
      persistWorkspaceState(
        rememberActiveProject(workspaceStateRef.current, nextProjectId),
      );

      const items = navigationResponse.navigation.items;
      const storedPage = getProjectUiState(
        workspaceStateRef.current,
        nextProjectId,
      ).lastPage;
      const requestedPageId =
        preferredPageId === undefined ? storedPage : preferredPageId;
      const pageExists =
        requestedPageId !== null &&
        findPage(items, requestedPageId) !== undefined;
      const pageToOpen = pageExists
        ? requestedPageId
        : findFirstPage(items)?.id;

      if (pageToOpen !== undefined) {
        await openDocument(nextProjectId, pageToOpen, items, historyMode);
      } else {
        setSelectedDocumentId(null);
        setSelectedDocument(null);
        setDraftContent("");
        setSaveState("saved");
        setStatusMessage("Create a page to start writing.");
        persistWorkspaceState(
          rememberActivePage(workspaceStateRef.current, nextProjectId, null),
        );
        syncBrowserPath(nextProjectId, null, historyMode);
      }
    } catch (error) {
      if (loadToken !== projectLoadTokenRef.current) {
        return;
      }
      setStatusMessage(getErrorMessage(error));
      setSaveState("failed");
    } finally {
      if (loadToken === projectLoadTokenRef.current) {
        setProjectLoading(false);
      }
    }
  }

  async function refreshProjectData(currentProjectId: string): Promise<Page[]> {
    const [navigationResponse, assetItems] = await Promise.all([
      getNavigation(currentProjectId),
      listAssets(currentProjectId),
    ]);

    setProject(navigationResponse.project);
    setNavigation(navigationResponse.navigation.items);
    setAssets(assetItems);
    return navigationResponse.navigation.items;
  }

  async function openDocument(
    currentProjectId: string,
    documentId: string,
    navItems?: Page[],
    historyMode: "push" | "replace" | "none" = "push",
  ): Promise<void> {
    const loadToken = documentLoadTokenRef.current + 1;
    documentLoadTokenRef.current = loadToken;
    setSaveState("loading");
    setMainPanel("editor");
    const items = navItems ?? navigation;
    expandAncestors(documentId, items);

    try {
      const document = await getDocument(currentProjectId, documentId);
      if (loadToken !== documentLoadTokenRef.current) {
        return;
      }
      if (projectIdRef.current !== currentProjectId) {
        return;
      }

      selectedDocumentIdRef.current = documentId;
      setSelectedDocumentId(documentId);
      setSelectedDocument(document);
      setDraftContent(document.content);
      setStatusMessage("Document loaded.");
      setSaveState("saved");
      persistWorkspaceState(
        rememberActivePage(
          workspaceStateRef.current,
          currentProjectId,
          documentId,
        ),
      );
      syncBrowserPath(currentProjectId, documentId, historyMode);
    } catch (error) {
      if (loadToken !== documentLoadTokenRef.current) {
        return;
      }
      setStatusMessage(getErrorMessage(error));
      setSaveState("failed");
    }
  }

  function queueGuardedAction(action: PendingGuardedAction): void {
    if (hasUnsavedChangesRef.current) {
      setPendingAction(action);
      return;
    }

    void executeGuardedAction(action);
  }

  async function executeGuardedAction(
    action: PendingGuardedAction,
  ): Promise<void> {
    if (action.kind === "switch-project") {
      await selectProject(
        action.projectSlug,
        action.pageId,
        action.historyMode ?? "push",
      );
      return;
    }

    if (action.kind === "create-project") {
      await performCreateProject({
        title: action.title,
        slug: action.slug,
      });
      return;
    }

    if (action.kind === "delete-project") {
      await performDeleteProject(action.projectSlug);
      return;
    }

    if (projectId === null) {
      return;
    }

    if (action.kind === "open") {
      await openDocument(projectId, action.documentId);
      return;
    }

    await moveNode(projectId, action.nodeId, {
      parentId: action.parentId,
      index: action.index,
    });
    const items = await refreshProjectData(projectId);
    if (selectedDocumentId !== null) {
      await openDocument(projectId, selectedDocumentId, items);
    }
  }

  async function handleDocumentSelection(documentId: string): Promise<void> {
    if (projectId === null || documentId === selectedDocumentId) {
      return;
    }

    try {
      flushActiveEditor();
    } catch {
      return;
    }

    if (hasUnsavedChangesRef.current) {
      queueGuardedAction({ kind: "open", documentId });
      return;
    }

    await openDocument(projectId, documentId);
  }

  async function handlePreviewPageLink(
    documentId: string,
    fragment?: string,
  ): Promise<void> {
    if (projectId === null) {
      return;
    }

    if (documentId === selectedDocumentId) {
      if (fragment !== undefined && fragment.length > 0) {
        scrollPreviewToFragment(fragment);
      }
      return;
    }

    if (hasUnsavedChanges) {
      queueGuardedAction({ kind: "open", documentId });
      return;
    }

    await openDocument(projectId, documentId);
    if (fragment !== undefined && fragment.length > 0) {
      window.setTimeout(() => {
        scrollPreviewToFragment(fragment);
      }, 400);
    }
  }

  function scrollPreviewToFragment(fragment: string): void {
    const root = document.querySelector(".markdown-preview");
    if (!(root instanceof HTMLElement)) {
      return;
    }
    const element = root.querySelector(`#${CSS.escape(fragment)}`);
    if (element instanceof HTMLElement) {
      revealContainers(element);
      element.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }

  async function confirmPendingAction(
    decision: "save" | "discard" | "cancel",
  ): Promise<void> {
    if (pendingAction === null || projectId === null) {
      return;
    }

    if (decision === "cancel") {
      setPendingAction(null);
      return;
    }

    const action = pendingAction;

    if (decision === "save") {
      const saved = await handleSave();
      if (!saved) {
        return;
      }
    }

    setPendingAction(null);
    await executeGuardedAction(action);
  }

  function buildCurrentViewerHref(): string | null {
    if (projectId === null) {
      return null;
    }
    return buildViewerPathFromPages(projectId, navigation, selectedDocumentId);
  }

  function openViewerTab(href: string): void {
    window.open(href, "_blank", "noopener,noreferrer");
  }

  function requestViewDocumentation(): void {
    try {
      flushActiveEditor();
    } catch {
      return;
    }
    const href = buildCurrentViewerHref();
    if (href === null) {
      return;
    }
    if (hasUnsavedChangesRef.current) {
      setViewDocsPromptOpen(true);
      return;
    }
    openViewerTab(href);
  }

  async function confirmViewDocumentation(
    decision: "save" | "saved" | "cancel",
  ): Promise<void> {
    if (decision === "cancel") {
      setViewDocsPromptOpen(false);
      return;
    }

    if (decision === "save") {
      const saved = await handleSave();
      if (!saved) {
        return;
      }
    }

    setViewDocsPromptOpen(false);
    const href = buildCurrentViewerHref();
    if (href !== null) {
      openViewerTab(href);
    }
  }

  function openBuildWorkspace(): void {
    if (projectId === null) {
      return;
    }
    try {
      flushActiveEditor();
    } catch {
      return;
    }
    setShowAssets(false);
    setMainPanel("build");
    setBuildPhase("loading");
    setBuildResult(null);
    setFolderExportMessage(null);
    setFolderExportError(null);
    setFolderConfirmReplace(false);
    setFolderDialogOpen(false);
    void refreshBuildStatus();
  }

  async function refreshBuildStatus(): Promise<void> {
    if (projectId === null) {
      return;
    }
    try {
      const report = await getProjectBuild(projectId);
      setBuildReport(report);
      if (report.state === "building") {
        setBuildPhase("building");
      } else if (report.state === "failed") {
        setBuildPhase("failed");
        setBuildResult(report);
      } else if (report.state === "completed_with_warnings") {
        setBuildPhase("completed_with_warnings");
        setBuildResult(report);
      } else if (report.state === "completed") {
        setBuildPhase("completed");
        setBuildResult(report);
      } else {
        setBuildPhase("ready");
      }
    } catch (error) {
      setBuildPhase("ready");
      setStatusMessage(getErrorMessage(error));
    }
  }

  async function runProjectBuild(options?: {
    skipUnsavedPrompt?: boolean;
  }): Promise<void> {
    if (projectId === null || buildPhase === "building") {
      return;
    }

    try {
      flushActiveEditor();
    } catch {
      return;
    }

    if (hasUnsavedChangesRef.current && options?.skipUnsavedPrompt !== true) {
      setBuildUnsavedPromptOpen(true);
      return;
    }

    setBuildPhase("building");
    setStatusMessage("Building documentation...");

    try {
      const result = await startProjectBuild(projectId);
      setBuildResult(result);
      await refreshBuildStatus();
      if (result.status === "failed") {
        setBuildPhase("failed");
        setStatusMessage("Build failed.");
        return;
      }
      setBuildPhase(
        result.status === "completed_with_warnings"
          ? "completed_with_warnings"
          : "completed",
      );
      setStatusMessage(
        result.status === "completed_with_warnings"
          ? "Build completed with warnings."
          : "Build completed successfully.",
      );
    } catch (error) {
      const failed: BuildResultPayload = {
        projectSlug: projectId,
        projectTitle: project?.title ?? projectId,
        status: "failed",
        pageCount: 0,
        assetCount: 0,
        durationMs: 0,
        outputDirectory: `data/builds/${projectId}/`,
        warnings: [],
        errors: [
          {
            severity: "error",
            code: error instanceof ApiError ? error.code : "BUILD_WRITE_FAILED",
            message: getErrorMessage(error),
          },
        ],
        hasPreviousBuild: buildReport?.buildAvailable ?? false,
        finishedAt: new Date().toISOString(),
      };
      setBuildResult(failed);
      setBuildPhase("failed");
      setStatusMessage(getErrorMessage(error));
      await refreshBuildStatus().catch(() => undefined);
    }
  }

  async function confirmBuildUnsaved(
    decision: "save" | "saved" | "cancel",
  ): Promise<void> {
    if (decision === "cancel") {
      setBuildUnsavedPromptOpen(false);
      return;
    }

    if (decision === "save") {
      const saved = await handleSave();
      if (!saved) {
        return;
      }
    }

    setBuildUnsavedPromptOpen(false);
    await runProjectBuild({ skipUnsavedPrompt: true });
  }

  function openBuildPreview(): void {
    if (projectId === null) {
      return;
    }
    openViewerTab(buildPreviewUrl(projectId));
  }

  function downloadWebsiteZip(): void {
    if (projectId === null) {
      return;
    }
    window.location.assign(websiteZipUrl(projectId));
  }

  function openFolderExportDialog(): void {
    setFolderDialogOpen(true);
    setFolderConfirmReplace(false);
    setFolderExportError(null);
  }

  function closeFolderExportDialog(): void {
    if (folderExportBusy) {
      return;
    }
    setFolderDialogOpen(false);
    setFolderConfirmReplace(false);
    setFolderExportError(null);
  }

  async function runFolderExport(replace: boolean): Promise<void> {
    if (projectId === null || folderExportBusy) {
      return;
    }
    setFolderExportBusy(true);
    setFolderExportError(null);
    setFolderExportMessage(null);
    try {
      const result = await exportWebsiteFolder(projectId, replace);
      setFolderConfirmReplace(false);
      setFolderDialogOpen(false);
      setFolderExportMessage(`Exported to ${result.destination}`);
      setStatusMessage(`Website exported to ${result.destination}`);
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === "EXPORT_DESTINATION_EXISTS"
      ) {
        setFolderConfirmReplace(true);
        setFolderExportError(null);
      } else {
        setFolderExportError(getErrorMessage(error));
      }
    } finally {
      setFolderExportBusy(false);
    }
  }

  function downloadProjectZip(): void {
    if (projectId === null || settingsExporting) {
      return;
    }
    setSettingsExporting(true);
    setStatusMessage("Exporting project...");
    window.location.assign(projectZipUrl(projectId));
    window.setTimeout(() => {
      setSettingsExporting(false);
      setStatusMessage("Project export started.");
    }, 500);
  }

  function openImportDialog(): void {
    setImportDialogOpen(true);
    setImportPreview(null);
    setImportError(null);
  }

  async function handleImportValidate(file: File): Promise<void> {
    setImportValidating(true);
    setImportError(null);
    try {
      const preview = await validateProjectImport(file);
      setImportPreview(preview);
    } catch (error) {
      setImportPreview(null);
      setImportError(getErrorMessage(error));
    } finally {
      setImportValidating(false);
    }
  }

  async function handleImportCommit(input: {
    title: string;
    slug: string;
  }): Promise<void> {
    if (importPreview === null || importingProject) {
      return;
    }
    setImportingProject(true);
    setImportError(null);
    try {
      const projectRecord = await commitProjectImport({
        importId: importPreview.importId,
        title: input.title,
        slug: input.slug,
      });
      const nextProjects = sortProjects([
        ...projects.filter((item) => item.slug !== projectRecord.slug),
        projectRecord,
      ]);
      setProjects(nextProjects);
      setImportDialogOpen(false);
      setImportPreview(null);
      setCreateDialogOpen(false);
      setRouteMissing(null);
      setStatusMessage(`Imported project ${projectRecord.title}.`);
      requestProjectSwitch(projectRecord.slug);
    } catch (error) {
      setImportError(getErrorMessage(error));
    } finally {
      setImportingProject(false);
    }
  }

  async function handleSave(): Promise<boolean> {
    const session = documentLoadTokenRef.current;
    if (
      projectId === null ||
      selectedDocument === null ||
      saveState === "loading" ||
      savingSessionRef.current === session
    ) {
      return false;
    }
    const isCurrent = () =>
      session === documentLoadTokenRef.current &&
      projectId === projectIdRef.current &&
      selectedDocument.id === selectedDocumentIdRef.current;

    let content: string;
    try {
      editorRef.current?.removeEmptyLinks();
      content = flushActiveEditor();
    } catch {
      setSaveState("failed");
      return false;
    }

    const canRetry = saveState === "failed" || saveState === "conflict";
    const dirty = content !== selectedDocument.content;
    if (!dirty && !canRetry) {
      return false;
    }

    editorRef.current?.markSaveBoundary();
    savingSessionRef.current = session;
    setSaveState("saving");
    setStatusMessage("Saving document...");

    try {
      const saved = await saveDocument(
        projectId,
        selectedDocument.id,
        content,
        selectedDocument.revision,
      );
      if (!isCurrent()) {
        return false;
      }
      // Acknowledge the snapshot without replacing edits made during the PUT.
      setSelectedDocument((current) =>
        current === null
          ? null
          : { ...current, content: saved.content, revision: saved.revision },
      );
      const clean = draftContentRef.current === saved.content;
      hasUnsavedChangesRef.current = !clean;
      setSaveState(clean ? "saved" : "unsaved");
      setStatusMessage(
        clean ? "All changes saved." : "Newer changes are still unsaved.",
      );
      return clean;
    } catch (error) {
      if (!isCurrent()) {
        return false;
      }
      if (error instanceof ApiError && error.status === 409) {
        setSaveState("conflict");
        setStatusMessage(
          "Conflict detected. Reload or copy your unsaved text.",
        );
      } else {
        setSaveState("failed");
        setStatusMessage(getErrorMessage(error));
      }

      return false;
    } finally {
      if (savingSessionRef.current === session) {
        savingSessionRef.current = null;
      }
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isSave =
        (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s";
      if (!isSave) {
        return;
      }

      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        const inDialog = target.closest(
          'dialog, [role="dialog"], .modal, .project-settings, .build-export-workspace',
        );
        if (
          inDialog !== null &&
          (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")
        ) {
          return;
        }
      }

      if (mainPanel !== "editor" || selectedDocument === null) {
        return;
      }

      event.preventDefault();
      void handleSave();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  function handleCreateProject(input: { title: string; slug: string }): void {
    if (creatingProject) {
      return;
    }

    if (hasUnsavedChangesRef.current) {
      queueGuardedAction({ kind: "create-project", ...input });
      return;
    }

    void performCreateProject(input);
  }

  async function performCreateProject(input: {
    title: string;
    slug: string;
  }): Promise<void> {
    if (creatingProject) {
      return;
    }

    setCreatingProject(true);
    setCreateProjectError(null);

    try {
      const created = await createProject(input);
      setProjects((current) => sortProjects([...current, created]));
      setCreateDialogOpen(false);
      await selectProject(created.slug, null, "push");
      setStatusMessage("Project created.");
    } catch (error) {
      setCreateProjectError(getErrorMessage(error));
      setCreateDialogOpen(true);
    } finally {
      setCreatingProject(false);
    }
  }

  async function handleSaveProject(input: {
    title: string;
    slug: string;
  }): Promise<void> {
    if (projectId === null || project === null || settingsSaving) {
      return;
    }

    const previousSlug = projectId;
    setSettingsSaving(true);
    setSettingsError(null);

    try {
      const updated = await patchProject(previousSlug, {
        title: input.title,
        slug: input.slug,
      });

      if (updated.slug !== previousSlug) {
        persistWorkspaceState(
          renameProjectUiState(
            workspaceStateRef.current,
            previousSlug,
            updated.slug,
          ),
        );
        projectIdRef.current = updated.slug;
        setProjectId(updated.slug);
        syncBrowserPath(updated.slug, selectedDocumentIdRef.current, "replace");
      }

      setProject(updated);
      setProjects((current) =>
        sortProjects([
          ...current.filter(
            (item) => item.slug !== previousSlug && item.slug !== updated.slug,
          ),
          updated,
        ]),
      );
      setStatusMessage(
        updated.slug !== previousSlug
          ? "Project updated."
          : "Project title updated.",
      );
    } catch (error) {
      setSettingsError(getErrorMessage(error));
    } finally {
      setSettingsSaving(false);
    }
  }

  function handleAppearanceSaved(updated: ProjectRecord): void {
    setProject((current) =>
      current?.slug === updated.slug ? updated : current,
    );
    setProjects((current) =>
      current.map((item) =>
        item.slug === updated.slug
          ? {
              ...updated,
              ...(item.pageCount === undefined
                ? {}
                : { pageCount: item.pageCount }),
            }
          : item,
      ),
    );
  }

  function requestDeleteProject(projectSlug: string): void {
    if (hasUnsavedChangesRef.current) {
      queueGuardedAction({ kind: "delete-project", projectSlug });
      return;
    }

    void performDeleteProject(projectSlug);
  }

  async function performDeleteProject(projectSlug: string): Promise<void> {
    if (settingsDeleting) {
      return;
    }

    setSettingsDeleting(true);
    setSettingsError(null);

    try {
      await deleteProject(projectSlug);
      persistWorkspaceState(
        removeProjectUiState(workspaceStateRef.current, projectSlug),
      );
      const remaining = sortProjects(await listProjects());
      setProjects(remaining);
      setMainPanel("editor");
      setStatusMessage("Project deleted.");

      if (remaining.length === 0) {
        projectIdRef.current = null;
        selectedDocumentIdRef.current = null;
        setProjectId(null);
        setProject(null);
        setNavigation([]);
        setAssets([]);
        setSelectedDocumentId(null);
        setSelectedDocument(null);
        setDraftContent("");
        setSaveState("saved");
        syncBrowserPath(null, null, "replace");
        return;
      }

      const nextSlug =
        resolveStartupProjectSlug(
          remaining.map((item) => item.slug),
          workspaceStateRef.current.lastProject,
        ) ?? remaining[0]?.slug;

      if (nextSlug !== undefined) {
        await selectProject(nextSlug, undefined, "replace");
      }
    } catch (error) {
      setSettingsError(getErrorMessage(error));
      setStatusMessage(getErrorMessage(error));
    } finally {
      setSettingsDeleting(false);
    }
  }

  function beginInlineCreate(input: Omit<DraftCreate, "title">): void {
    setMenuOpenId(null);
    setDraftCreate({ ...input, title: "New page" });
    if (input.parentId !== null) {
      setPageExpanded(input.parentId, true);
    }
  }

  async function submitInlineCreate(): Promise<void> {
    if (projectId === null || draftCreate === null || creatingPage) {
      return;
    }

    const title = draftCreate.title.trim();
    if (title.length === 0) {
      return;
    }

    setCreatingPage(true);
    try {
      let parentId = draftCreate.parentId;
      let index: number | undefined;

      if (draftCreate.mode === "sibling" && draftCreate.afterId !== undefined) {
        const location = findLocation(navigation, draftCreate.afterId);
        if (location === undefined) {
          throw new Error("Could not find sibling position.");
        }
        parentId = location.parentId;
        index = location.index + 1;
      } else if (
        draftCreate.mode === "child" &&
        draftCreate.parentId !== null
      ) {
        const parent = findPage(navigation, draftCreate.parentId);
        index = parent?.children?.length ?? 0;
      } else if (draftCreate.mode === "root") {
        parentId = null;
        index = navigation.length;
      }

      const document = await createDocument(projectId, {
        title,
        parentId,
        ...(index === undefined ? {} : { index }),
      });
      setDraftCreate(null);
      const items = await refreshProjectData(projectId);
      expandAncestors(document.id, items);
      if (draftCreate.parentId !== null) {
        setPageExpanded(draftCreate.parentId, true);
      }
      await openDocument(projectId, document.id, items);
    } catch (error) {
      setDraftCreate((current) =>
        current === null ? null : { ...current, title },
      );
      setStatusMessage(getErrorMessage(error));
    } finally {
      setCreatingPage(false);
    }
  }

  async function handleRenamePage(page: Page): Promise<void> {
    if (projectId === null) {
      return;
    }

    const title = window.prompt("New title", page.title);
    if (title === null || title.trim().length === 0) {
      return;
    }

    await patchDocument(projectId, page.id, { title: title.trim() });
    if (selectedDocument?.id === page.id) {
      setSelectedDocument({ ...selectedDocument, title: title.trim() });
    }
    await refreshProjectData(projectId);
  }

  async function handleDuplicatePage(page: Page): Promise<void> {
    if (projectId === null) {
      return;
    }

    let includeChildren = false;
    if (window.confirm("Duplicate page and subpages?")) {
      includeChildren = true;
    } else if (!window.confirm("Duplicate this page only?")) {
      return;
    }

    const duplicate = await duplicateDocument(projectId, page.id, {
      includeChildren,
    });
    const items = await refreshProjectData(projectId);
    expandAncestors(duplicate.id, items);
    await openDocument(projectId, duplicate.id, items);
  }

  async function handleDeletePage(page: Page): Promise<void> {
    if (projectId === null) {
      return;
    }

    const preview = await previewDelete(projectId, page.id);
    const descendantNote =
      preview.descendantCount > 0
        ? ` This will also delete ${String(preview.descendantCount)} nested page(s).`
        : "";
    const referenceNote =
      preview.referencedBy.length > 0
        ? ` ${String(preview.referencedBy.length)} other page(s) link here: ${preview.referencedBy.map((item) => item.title).join(", ")}.`
        : "";

    const confirmed = window.confirm(
      `Delete page "${page.title}"?${descendantNote}${referenceNote}`,
    );
    if (!confirmed) {
      return;
    }

    await deleteDocument(projectId, page.id);
    const items = await refreshProjectData(projectId);

    if (selectedDocumentId === page.id) {
      setSelectedDocumentId(null);
      setSelectedDocument(null);
      setDraftContent("");
    }

    const firstPage = findFirstPage(items);
    if (firstPage !== undefined) {
      await openDocument(projectId, firstPage.id, items);
    } else {
      setSaveState("saved");
      setStatusMessage("Create a page to start writing.");
    }
  }

  function buildMoveTargetOptions(
    node: Page,
  ): Array<{ id: string; label: string }> {
    const blocked = new Set(collectDescendantIds(node));
    const options: Array<{ id: string; label: string }> = [
      { id: "", label: "Root" },
    ];

    for (const page of flattenPages(navigation)) {
      if (blocked.has(page.id)) {
        continue;
      }
      const depth = pageDepth(navigation, page.id) ?? 1;
      const indent = "  ".repeat(Math.max(0, depth - 1));
      options.push({ id: page.id, label: `${indent}${page.title}` });
    }

    return options;
  }

  function handleMovePage(page: Page): void {
    if (projectId === null) {
      return;
    }

    const options = buildMoveTargetOptions(page);
    const promptLines = options
      .map(
        (option) =>
          `${option.id.length === 0 ? "(empty)" : option.id}: ${option.label}`,
      )
      .join("\n");
    const destination = window.prompt(
      `Move "${page.title}" to parent page id (leave empty for root):\n${promptLines}`,
      "",
    );

    if (destination === null) {
      return;
    }

    const parentId =
      destination.trim().length === 0 ? null : destination.trim();
    if (parentId !== null && !findPage(navigation, parentId)) {
      setStatusMessage("Invalid parent page id.");
      return;
    }

    const blocked = new Set(collectDescendantIds(page));
    if (parentId !== null && blocked.has(parentId)) {
      setStatusMessage("Cannot move a page under itself or its descendants.");
      return;
    }

    const parentChildren =
      parentId === null
        ? navigation
        : (findPage(navigation, parentId)?.children ?? []);
    const index = parentChildren.length;

    queueGuardedAction({
      kind: "move",
      nodeId: page.id,
      parentId,
      index,
    });
  }

  function handleReorderPage(page: Page, direction: -1 | 1): void {
    if (projectId === null) {
      return;
    }

    const location = findLocation(navigation, page.id);
    if (location === undefined) {
      return;
    }

    const siblings =
      location.parentId === null
        ? navigation
        : (findPage(navigation, location.parentId)?.children ?? []);
    const targetIndex = location.index + direction;
    if (targetIndex < 0 || targetIndex >= siblings.length) {
      return;
    }

    queueGuardedAction({
      kind: "reorder",
      nodeId: page.id,
      parentId: location.parentId,
      index: targetIndex,
    });
  }

  function chooseUpload(): void {
    imageTarget.current = editorRef.current?.captureInsertion() ?? null;
    uploadInputRef.current?.click();
  }

  async function handleAssetUpload(
    file: File,
    target = editorRef.current?.captureInsertion(),
  ): Promise<void> {
    if (projectId === null) {
      return;
    }

    try {
      const result = await uploadAsset(projectId, file, selectedDocument?.id);
      if (result.markdown !== undefined) {
        target?.insert(result.markdown.trimEnd() + "\n");
      }
      if (projectIdRef.current === projectId)
        await refreshProjectData(projectId);
    } catch (error) {
      setStatusMessage(getErrorMessage(error));
    }
  }

  function handleInsertAsset(asset: AssetSummary): void {
    if (selectedDocument === null) {
      return;
    }

    const target = assetPickerOpen
      ? imageTarget.current
      : editorRef.current?.captureInsertion();
    target?.insert(`![](../assets/images/${asset.name})\n`);
  }

  async function handleCopyAsset(asset: AssetSummary): Promise<void> {
    if (selectedDocument === null) {
      return;
    }

    await navigator.clipboard.writeText(`![](../assets/images/${asset.name})`);
    setStatusMessage("Markdown image link copied.");
  }

  async function handleDeleteAsset(asset: AssetSummary): Promise<void> {
    if (projectId === null) {
      return;
    }

    try {
      await deleteAsset(projectId, asset.id);
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === "ASSET_IN_USE" &&
        window.confirm(
          "This asset is still referenced by one or more documents. Delete it anyway?",
        )
      ) {
        await deleteAsset(projectId, asset.id, true);
      } else {
        setStatusMessage(getErrorMessage(error));
        return;
      }
    }

    await refreshProjectData(projectId);
  }

  function applyInline(before: string, after?: string): void {
    editorRef.current?.wrapSelection(before, after);
  }

  function applyBlock(prefix: string, placeholderText?: string): void {
    editorRef.current?.block(prefix, placeholderText);
  }

  const breadcrumbItems =
    selectedDocument === null
      ? []
      : buildBreadcrumbs(navigation, selectedDocument.id);
  const breadcrumbLabel = breadcrumbItems.map((item) => item.title).join(" / ");

  if (bootstrapping) {
    return <main className="loading-state">Loading Lorendoc...</main>;
  }

  if (projects.length === 0 || routeMissing !== null) {
    return (
      <>
        <main className="empty-state-shell">
          <section className="empty-state-card">
            {routeMissing !== null ? (
              <div className="welcome-icon" aria-hidden="true">
                !
              </div>
            ) : (
              <img className="welcome-brand" src={lorendocLogo} alt="" />
            )}
            {routeMissing !== null ? (
              <>
                <h1>Project not found</h1>
                <p>
                  The project <strong>{routeMissing.projectSlug}</strong> is not
                  available. Choose another project or create a new one.
                </p>
                {projects.length > 0 ? (
                  <div className="welcome-actions">
                    <ProjectSwitcher
                      projects={projects}
                      activeSlug={null}
                      onSelect={(slug) => {
                        setRouteMissing(null);
                        requestProjectSwitch(slug);
                      }}
                      onCreateProject={() => {
                        setCreateProjectError(null);
                        setCreateDialogOpen(true);
                      }}
                      onImportProject={openImportDialog}
                    />
                  </div>
                ) : (
                  <div className="welcome-actions">
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => {
                        setCreateProjectError(null);
                        setCreateDialogOpen(true);
                      }}
                    >
                      + Create project
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={openImportDialog}
                    >
                      Import project
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <h1>Welcome to Lorendoc</h1>
                <p>Create your first documentation project.</p>
                <div className="welcome-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      setCreateProjectError(null);
                      setCreateDialogOpen(true);
                    }}
                  >
                    + Create project
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={openImportDialog}
                  >
                    Import project
                  </button>
                </div>
              </>
            )}
            <p className="status-inline">{statusMessage}</p>
          </section>
        </main>
        <CreateProjectDialog
          open={createDialogOpen}
          submitting={creatingProject}
          errorMessage={createProjectError}
          onClose={() => {
            if (!creatingProject) {
              setCreateDialogOpen(false);
              setCreateProjectError(null);
            }
          }}
          onSubmit={handleCreateProject}
        />
        <ImportProjectDialog
          open={importDialogOpen}
          validating={importValidating}
          importing={importingProject}
          preview={importPreview}
          errorMessage={importError}
          onClose={() => {
            if (!importValidating && !importingProject) {
              setImportDialogOpen(false);
              setImportPreview(null);
              setImportError(null);
            }
          }}
          onValidate={(file) => {
            void handleImportValidate(file);
          }}
          onImport={(input) => {
            void handleImportCommit(input);
          }}
        />
      </>
    );
  }

  function preserveToolbarSelection(event: ReactMouseEvent): void {
    event.preventDefault();
  }

  function chooseTheme(next: EditorThemePreference): void {
    setThemePreference(next);
    saveEditorThemePreference(next);
  }

  function insertImageFromUrl(): void {
    const target = editorRef.current?.captureInsertion();
    const url = window.prompt("Image URL", "https://");
    if (url === null) {
      return;
    }
    const trimmed = url.trim();
    if (trimmed.length === 0) {
      return;
    }
    target?.insert(`![Image](${trimmed})`);
  }

  const filteredAssets = assets.filter((asset) => {
    const query = assetPickerQuery.trim().toLowerCase();
    if (query.length === 0) {
      return true;
    }
    return asset.name.toLowerCase().includes(query);
  });

  return (
    <main
      className="workspace-shell"
      onClick={() => {
        if (menuOpenId !== null) {
          setMenuOpenId(null);
        }
      }}
    >
      <input
        ref={uploadInputRef}
        hidden
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) {
            void handleAssetUpload(file, imageTarget.current);
          }
          event.target.value = "";
        }}
      />
      <header className="app-header">
        <div className="app-header-start">
          <img className="logo-mark" src={lorendocLogo} alt="" />
          <span className="brand-name">Lorendoc</span>
        </div>
        <div className="app-header-center">
          <div className="mode-switch" role="group" aria-label="Editor modes">
            {EDITOR_MODES.map((item) => (
              <button
                key={item}
                type="button"
                onMouseDown={preserveToolbarSelection}
                aria-pressed={mainPanel === "editor" && activeMode === item}
                className={
                  mainPanel === "editor" && activeMode === item
                    ? "is-active"
                    : undefined
                }
                onClick={() => {
                  requestModeChange(item);
                }}
              >
                <EditorModeIcon mode={item} />
                {modeLabel(item)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ghost-button"
            disabled={projectId === null}
            onClick={() => {
              requestViewDocumentation();
            }}
          >
            View documentation
          </button>
        </div>
        <div className="app-header-end">
          <button
            type="button"
            className={`build-header-button${
              mainPanel === "build" ? " is-active" : ""
            }`}
            disabled={projectId === null}
            onClick={() => {
              openBuildWorkspace();
            }}
          >
            <CubeHeaderIcon /> Build & Export
          </button>
          <button
            type="button"
            className="theme-toggle-button"
            role="switch"
            aria-checked={resolvedTheme === "dark"}
            aria-label="Dark theme"
            title={themeAction}
            onClick={() => {
              chooseTheme(resolvedTheme === "dark" ? "light" : "dark");
            }}
          >
            <span aria-hidden="true">
              {resolvedTheme === "dark" ? <MoonIcon /> : <SunIcon />}
            </span>
          </button>
        </div>
      </header>
      <div className="workspace-main">
        <aside
          id="project-sidebar"
          className="sidebar"
          style={{ width: `${String(sidebarWidth)}px` }}
        >
          <section className="sidebar-section">
            <div className="sidebar-project-switcher">
              <ProjectSwitcher
                projects={projects}
                activeSlug={projectId}
                onSelect={(slug) => requestProjectSwitch(slug)}
                onCreateProject={() => {
                  setCreateProjectError(null);
                  setCreateDialogOpen(true);
                }}
                onImportProject={openImportDialog}
              />
              <button
                type="button"
                className="icon-button sidebar-settings-button"
                aria-label="Project settings"
                title="Project settings"
                aria-pressed={mainPanel === "settings"}
                disabled={project === null}
                onClick={() => {
                  try {
                    flushActiveEditor();
                  } catch {
                    return;
                  }
                  setShowAssets(false);
                  setSettingsError(null);
                  setMainPanel("settings");
                }}
              >
                <SettingsIcon />
              </button>
            </div>
            <nav className="tree" aria-label="Documentation pages">
              {navigation.length === 0 && draftCreate?.mode !== "root" ? (
                <p className="placeholder-copy">
                  Create a page to start structuring docs.
                </p>
              ) : (
                <NavigationTree
                  items={navigation}
                  depth={1}
                  parentId={null}
                  expanded={isExpanded}
                  draftCreate={draftCreate}
                  inlineCreateInputRef={inlineCreateInputRef}
                  creatingPage={creatingPage}
                  menuOpenId={menuOpenId}
                  navigation={navigation}
                  selectedDocumentId={selectedDocumentId}
                  onSelectDocument={(documentId) =>
                    void handleDocumentSelection(documentId)
                  }
                  onToggleExpanded={(pageId) =>
                    setPageExpanded(pageId, !isExpanded(pageId))
                  }
                  onToggleMenu={(nodeId) =>
                    setMenuOpenId((current) =>
                      current === nodeId ? null : nodeId,
                    )
                  }
                  onBeginChildCreate={(parentId) =>
                    beginInlineCreate({ mode: "child", parentId })
                  }
                  onBeginSiblingCreate={(afterId, parentId) =>
                    beginInlineCreate({ mode: "sibling", parentId, afterId })
                  }
                  onDraftCreateChange={(title) =>
                    setDraftCreate((current) =>
                      current === null ? null : { ...current, title },
                    )
                  }
                  onDraftCreateCancel={() => setDraftCreate(null)}
                  onDraftCreateSubmit={() => void submitInlineCreate()}
                  onRenamePage={(page) => void handleRenamePage(page)}
                  onDuplicatePage={(page) => void handleDuplicatePage(page)}
                  onDeletePage={(page) => void handleDeletePage(page)}
                  onMovePage={(page) => handleMovePage(page)}
                  onReorderPage={(page, direction) =>
                    handleReorderPage(page, direction)
                  }
                />
              )}
              {navigation.length === 0 && draftCreate?.mode === "root" ? (
                <ul className="tree-list">
                  <InlineCreateRow
                    draftCreate={draftCreate}
                    depth={1}
                    inlineCreateInputRef={inlineCreateInputRef}
                    creatingPage={creatingPage}
                    onDraftCreateChange={(title) =>
                      setDraftCreate((current) =>
                        current === null ? null : { ...current, title },
                      )
                    }
                    onDraftCreateCancel={() => setDraftCreate(null)}
                    onDraftCreateSubmit={() => void submitInlineCreate()}
                  />
                </ul>
              ) : null}
            </nav>
            {draftCreate?.mode !== "root" ? (
              <button
                type="button"
                className="tree-add-page"
                onClick={() =>
                  beginInlineCreate({ mode: "root", parentId: null })
                }
              >
                + Add page
              </button>
            ) : null}
          </section>

          <section className="sidebar-section resources-section">
            <p className="section-label">Resources</p>
            <button
              type="button"
              className={`resource-item ${showAssets ? "is-active" : ""}`}
              onClick={() => {
                try {
                  flushActiveEditor();
                } catch {
                  return;
                }
                setMainPanel("editor");
                setShowAssets((current) => !current);
              }}
            >
              <span className="resource-item-name">
                <ImagesIcon /> Assets
              </span>
              <span className="resource-badge">{assets.length}</span>
            </button>
          </section>

          <div className="sidebar-footer">
            {projectLoading ? (
              <span>Loading...</span>
            ) : (
              <span className="sidebar-credit">Powered by Lorendoc</span>
            )}
          </div>
          <PaneResizeHandle
            className="sidebar-resize-handle"
            label="Resize project sidebar"
            controls="project-sidebar"
            value={sidebarWidth}
            min={MIN_SIDEBAR_WIDTH}
            max={MAX_SIDEBAR_WIDTH}
            step={8}
            unit="px"
            onResize={setSidebarWidth}
          />
        </aside>

        <section className="editor-section">
          {mainPanel === "build" ? (
            <BuildExportPanel
              projectTitle={project?.title ?? "Project"}
              projectSlug={projectId}
              phase={buildPhase}
              report={buildReport}
              result={buildResult}
              hasUnsavedChanges={hasUnsavedChanges}
              folderExportBusy={folderExportBusy}
              folderExportMessage={folderExportMessage}
              onBackToEditor={() => {
                if (buildPhase !== "building") {
                  setMainPanel("editor");
                }
              }}
              onBuild={() => {
                void runProjectBuild();
              }}
              onPreviewBuild={openBuildPreview}
              onDownloadZip={downloadWebsiteZip}
              onExportFolder={openFolderExportDialog}
              onCopyPath={(path) => {
                void navigator.clipboard.writeText(path).then(
                  () => {
                    setStatusMessage("Path copied.");
                  },
                  () => {
                    setStatusMessage("Could not copy path.");
                  },
                );
              }}
            />
          ) : mainPanel === "settings" && project !== null ? (
            <ProjectSettingsPanel
              project={project}
              saving={settingsSaving}
              deleting={settingsDeleting}
              exporting={settingsExporting}
              errorMessage={settingsError}
              onSave={(input) => void handleSaveProject(input)}
              onAppearanceSaved={handleAppearanceSaved}
              onDelete={(slug) => requestDeleteProject(slug)}
              onExportProject={downloadProjectZip}
              onClose={() => setMainPanel("editor")}
            />
          ) : selectedDocument === null ? (
            <section className="blank-workspace">
              {navigation.length === 0 ? (
                <>
                  <div className="welcome-icon" aria-hidden="true">
                    📄
                  </div>
                  <h2>Your project is ready</h2>
                  <p>Create your first page to start writing documentation.</p>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() =>
                      beginInlineCreate({ mode: "root", parentId: null })
                    }
                  >
                    + Create first page
                  </button>
                </>
              ) : (
                <>
                  <h2>No page selected</h2>
                  <p>
                    Select a page from the navigation tree or create a new one.
                  </p>
                </>
              )}
            </section>
          ) : (
            <>
              <div className="workspace-header">
                <nav className="breadcrumbs" aria-label="Breadcrumb">
                  {breadcrumbLabel}
                </nav>
                <div className="document-save-actions">
                  <span
                    className={`save-pill ${savePillClass(saveState, hasUnsavedChanges)}`}
                  >
                    <span className="save-dot" aria-hidden="true" />
                    {saveLabel(saveState)}
                  </span>
                  <button
                    type="button"
                    className="primary-button document-save-button"
                    disabled={
                      saveState === "saving" ||
                      saveState === "loading" ||
                      (!hasUnsavedChanges &&
                        saveState !== "failed" &&
                        saveState !== "conflict")
                    }
                    onClick={() => void handleSave()}
                  >
                    <SaveIcon />
                    {saveButtonLabel(saveState)}
                  </button>
                </div>
              </div>
              <div className="toolbar" aria-label="Formatting toolbar">
                <button
                  type="button"
                  title="Undo (Ctrl/Cmd+Z)"
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => editorRef.current?.undo()}
                >
                  ↶
                </button>
                <button
                  type="button"
                  title="Redo (Ctrl/Cmd+Shift+Z)"
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => editorRef.current?.redo()}
                >
                  ↷
                </button>
                <span className="toolbar-divider" />
                <select
                  className="toolbar-heading-select"
                  aria-label="Paragraph style"
                  title="Paragraph / Heading"
                  value={
                    activeFormats.heading === null
                      ? "0"
                      : String(activeFormats.heading)
                  }
                  onChange={(event) => {
                    const level = Number(event.target.value);
                    editorRef.current?.setHeadingLevel(level);
                    setActiveFormats((current) => ({
                      ...current,
                      heading: level || null,
                    }));
                  }}
                >
                  <option value="0">Paragraph</option>
                  <option value="1">Heading 1</option>
                  <option value="2">Heading 2</option>
                  <option value="3">Heading 3</option>
                  <option value="4">Heading 4</option>
                  <option value="5">Heading 5</option>
                  <option value="6">Heading 6</option>
                </select>
                <button
                  type="button"
                  title="Bold (Ctrl/Cmd+B)"
                  aria-pressed={activeFormats.strong}
                  className={activeFormats.strong ? "is-active" : undefined}
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => applyInline("**")}
                >
                  <strong>B</strong>
                </button>
                <button
                  type="button"
                  title="Italic (Ctrl/Cmd+I)"
                  aria-pressed={activeFormats.emphasis}
                  className={activeFormats.emphasis ? "is-active" : undefined}
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => applyInline("*")}
                >
                  <em>I</em>
                </button>
                <button
                  type="button"
                  title="Strikethrough (Ctrl/Cmd+Shift+X)"
                  aria-pressed={activeFormats.strikethrough}
                  className={
                    activeFormats.strikethrough ? "is-active" : undefined
                  }
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => applyInline("~~")}
                >
                  <s>S</s>
                </button>
                <span className="toolbar-divider" />
                <button
                  type="button"
                  title="Bullet list"
                  className={
                    activeFormats.bulletList && !activeFormats.taskList
                      ? "is-active"
                      : undefined
                  }
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => applyBlock("- ", "List item")}
                >
                  •
                </button>
                <button
                  type="button"
                  title="Ordered list"
                  className={
                    activeFormats.orderedList ? "is-active" : undefined
                  }
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => applyBlock("1. ", "List item")}
                >
                  1.
                </button>
                <button
                  type="button"
                  title="Task list"
                  className={activeFormats.taskList ? "is-active" : undefined}
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => applyBlock("- [ ] ", "Task item")}
                >
                  ☑
                </button>
                <span className="toolbar-divider" />
                <span className="toolbar-table-wrap">
                  <button
                    type="button"
                    title="Link"
                    aria-label="Link"
                    aria-expanded={linkTarget !== null}
                    onMouseDown={preserveToolbarSelection}
                    onClick={() => {
                      const target = linkTarget
                        ? null
                        : editorRef.current?.captureInsertion();
                      setLinkTarget(
                        target
                          ? {
                              text: target.text,
                              insert(markdown) {
                                target.insert(markdown);
                                return true;
                              },
                            }
                          : null,
                      );
                    }}
                  >
                    🔗
                  </button>
                  {linkTarget && (
                    <form
                      key={linkTarget.from ?? "create"}
                      className="ld-menu link-entry"
                      onBlur={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget))
                          setLinkTarget(null);
                      }}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setLinkTarget(null);
                          editorRef.current?.focus();
                        } else if (
                          event.key === "Enter" &&
                          event.target instanceof HTMLInputElement
                        ) {
                          event.preventDefault();
                          event.currentTarget.requestSubmit();
                        }
                      }}
                      onSubmit={(event) => {
                        event.preventDefault();
                        const input =
                          event.currentTarget.querySelector<HTMLInputElement>(
                            '[name="url"]',
                          );
                        const url = input?.value.trim() ?? "";
                        const text = event.currentTarget
                          .querySelector<HTMLInputElement>('[name="label"]')
                          ?.value.trim();
                        if (!url) {
                          input?.setCustomValidity("Enter a link URL.");
                          input?.reportValidity();
                          return;
                        }
                        if (
                          /^[a-z][a-z\d+.-]*:/iu.test(url) &&
                          !/^(?:https?|mailto):/iu.test(url)
                        ) {
                          input?.setCustomValidity(
                            "Use HTTP, HTTPS, mailto or a relative link.",
                          );
                          input?.reportValidity();
                          return;
                        }
                        const href =
                          url === linkTarget.url &&
                          linkTarget.originalDestination
                            ? linkTarget.originalDestination
                            : url.replace(/[\s()|<>\\]/gu, (char) =>
                                char === "("
                                  ? "%28"
                                  : char === ")"
                                    ? "%29"
                                    : encodeURIComponent(char),
                              );
                        const label =
                          text &&
                          text === linkTarget.text &&
                          linkTarget.originalLabel
                            ? linkTarget.originalLabel
                            : (text || url).replace(/[\\[\]]/gu, "\\$&");
                        if (
                          !linkTarget.insert(
                            `[${label}](${href}${linkTarget.titleSuffix ?? ""})`,
                          )
                        ) {
                          setStatusMessage(
                            "The link changed while the form was open. Reopen it to try again.",
                          );
                        }
                        setLinkTarget(null);
                      }}
                    >
                      <label>
                        Link URL
                        <input
                          autoFocus
                          required
                          name="url"
                          aria-label="Link URL"
                          placeholder="https://"
                          defaultValue={linkTarget.url ?? ""}
                          onInput={(event) =>
                            event.currentTarget.setCustomValidity("")
                          }
                        />
                      </label>
                      <label>
                        Link text
                        <input
                          name="label"
                          aria-label="Link text"
                          placeholder="Defaults to URL"
                          defaultValue={linkTarget.text}
                        />
                      </label>
                      {linkTarget.originalLabel !== undefined && (
                        <button
                          type="button"
                          className="unlink-button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            if (
                              !linkTarget.insert(
                                linkTarget.originalLabel ?? linkTarget.text,
                              )
                            ) {
                              setStatusMessage(
                                "The link changed while the form was open. Reopen it to try again.",
                              );
                            }
                            setLinkTarget(null);
                          }}
                        >
                          Remove link
                        </button>
                      )}
                      <button
                        type="submit"
                        className="icon-button"
                        aria-label={
                          linkTarget.url === undefined
                            ? "Insert link"
                            : "Update link"
                        }
                        onMouseDown={(event) => event.preventDefault()}
                      >
                        ✓
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Cancel link"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setLinkTarget(null);
                          editorRef.current?.focus();
                        }}
                      >
                        ×
                      </button>
                    </form>
                  )}
                </span>
                <span className="toolbar-table-wrap" ref={imageInsertMenuRef}>
                  <button
                    type="button"
                    title="Image"
                    aria-label="Insert image"
                    aria-expanded={imageInsertMenuOpen}
                    aria-haspopup="menu"
                    onMouseDown={preserveToolbarSelection}
                    onClick={() => {
                      setImageInsertMenuOpen((open) => !open);
                    }}
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M13 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8" />
                      <circle cx="8" cy="9" r="1.6" />
                      <path d="m3 18 5-5 3 3 5-5 5 5M19 2v6m-3-3h6" />
                    </svg>
                  </button>
                  {imageInsertMenuOpen ? (
                    <div className="ld-menu image-insert-menu" role="menu">
                      <button
                        type="button"
                        className="ld-menu-item"
                        role="menuitem"
                        onMouseDown={preserveToolbarSelection}
                        onClick={() => {
                          setImageInsertMenuOpen(false);
                          chooseUpload();
                        }}
                      >
                        <span className="ld-menu-icon" aria-hidden="true">
                          <UploadIcon />
                        </span>
                        <span className="ld-menu-label">Upload image</span>
                      </button>
                      <button
                        type="button"
                        className="ld-menu-item"
                        role="menuitem"
                        onMouseDown={preserveToolbarSelection}
                        onClick={() => {
                          setImageInsertMenuOpen(false);
                          imageTarget.current =
                            editorRef.current?.captureInsertion() ?? null;
                          setAssetPickerQuery("");
                          setAssetPickerOpen(true);
                          setShowAssets(false);
                        }}
                      >
                        <span className="ld-menu-icon" aria-hidden="true">
                          <ImagesIcon />
                        </span>
                        <span className="ld-menu-label">
                          Choose from assets
                        </span>
                      </button>
                      <button
                        type="button"
                        className="ld-menu-item"
                        role="menuitem"
                        onMouseDown={preserveToolbarSelection}
                        onClick={() => {
                          setImageInsertMenuOpen(false);
                          insertImageFromUrl();
                        }}
                      >
                        <span className="ld-menu-icon" aria-hidden="true">
                          <LinkIcon />
                        </span>
                        <span className="ld-menu-label">Insert from URL</span>
                      </button>
                    </div>
                  ) : null}
                </span>
                <button
                  type="button"
                  title="Inline code"
                  className={activeFormats.inlineCode ? "is-active" : undefined}
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => applyInline("`")}
                >
                  {"</>"}
                </button>
                <button
                  type="button"
                  title="Code block"
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => editorRef.current?.insertCodeBlock()}
                >
                  ```
                </button>
                <button
                  type="button"
                  title="Insert callout"
                  aria-label="Insert callout"
                  aria-haspopup="menu"
                  onMouseDown={preserveToolbarSelection}
                  onClick={(event) =>
                    editorRef.current?.openCalloutMenu(event.currentTarget)
                  }
                >
                  ⓘ
                </button>
                <button
                  type="button"
                  title="Insert tabs, cards, accordion or Mermaid diagram"
                  aria-label="Insert tabs, cards, accordion or Mermaid diagram"
                  aria-haspopup="menu"
                  onMouseDown={preserveToolbarSelection}
                  onClick={(event) =>
                    editorRef.current?.openContainerMenu(event.currentTarget)
                  }
                >
                  ▤
                </button>
                <button
                  type="button"
                  title="Quote"
                  className={activeFormats.blockquote ? "is-active" : undefined}
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => applyBlock("> ", "Quote")}
                >
                  “
                </button>
                <button
                  type="button"
                  title="Horizontal rule"
                  onMouseDown={preserveToolbarSelection}
                  onClick={() => editorRef.current?.insertHorizontalRule()}
                >
                  —
                </button>
                <span className="toolbar-table-wrap">
                  <button
                    type="button"
                    title="Table"
                    aria-expanded={insertTableMenuOpen}
                    aria-haspopup="dialog"
                    onMouseDown={preserveToolbarSelection}
                    onClick={() => setInsertTableMenuOpen((open) => !open)}
                  >
                    ⊞
                  </button>
                  <InsertTableMenu
                    open={insertTableMenuOpen}
                    onClose={() => setInsertTableMenuOpen(false)}
                    onInsert={(rows, cols) => {
                      editorRef.current?.insertTable(rows, cols);
                    }}
                  />
                </span>
              </div>
              <div
                className={`editor-layout mode-${activeMode}`}
                style={{
                  ["--preview-source-share" as string]: `${String(previewSourceWidth)}fr`,
                  ["--preview-rendered-share" as string]: `${String(100 - previewSourceWidth)}fr`,
                }}
              >
                <section id="workspace-editor-pane" className="editor-pane">
                  <MarkdownEditor
                    key={`${projectId ?? ""}:${selectedDocumentId ?? ""}`}
                    ref={editorRef}
                    value={draftContent}
                    presentation={activeMode === "visual" ? "visual" : "source"}
                    onChange={updateDraft}
                    onEditLink={setLinkTarget}
                    onCursorChange={setCursor}
                    onImageDrop={async (file) => {
                      await handleAssetUpload(file);
                    }}
                    resolveImageSrc={resolveImageSrc}
                  />
                </section>
                {activeMode === "preview" ? (
                  <PaneResizeHandle
                    className="preview-resize-handle"
                    label="Resize source and preview"
                    controls="workspace-editor-pane"
                    value={previewSourceWidth}
                    min={MIN_PREVIEW_SOURCE_WIDTH}
                    max={MAX_PREVIEW_SOURCE_WIDTH}
                    step={3}
                    unit="%"
                    onResize={setPreviewSourceWidth}
                  />
                ) : null}
                <section className="preview-pane">
                  <div className="preview-header">Live Preview</div>
                  <MarkdownPreview
                    key={`${projectId ?? ""}:${selectedDocumentId ?? ""}`}
                    content={draftContent}
                    projectSlug={projectId}
                    pageId={selectedDocumentId}
                    visible={activeMode === "preview"}
                    onPageLink={(documentId, fragment) =>
                      void handlePreviewPageLink(documentId, fragment)
                    }
                  />
                </section>
              </div>
            </>
          )}
        </section>

        {showAssets ? (
          <aside className="asset-drawer" aria-label="Project assets">
            <div className="asset-panel-header">
              <strong>Images</strong>
              <div className="icon-actions">
                <button
                  type="button"
                  className="primary-button small-button"
                  onClick={chooseUpload}
                >
                  Upload
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Close images"
                  onClick={() => setShowAssets(false)}
                >
                  ×
                </button>
              </div>
            </div>
            <div className="asset-list">
              {assets.length === 0 ? (
                <p className="placeholder-copy">No images uploaded yet.</p>
              ) : (
                assets.map((asset) => (
                  <article key={asset.id} className="asset-card">
                    <img
                      alt={asset.name}
                      src={assetFileUrl(projectId ?? "", asset.id)}
                    />
                    <div className="asset-meta">
                      <strong>{asset.name}</strong>
                      <span>{formatBytes(asset.size)}</span>
                    </div>
                    <div className="asset-actions">
                      <button
                        type="button"
                        onClick={() => handleInsertAsset(asset)}
                      >
                        Insert
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyAsset(asset)}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAsset(asset)}
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
          </aside>
        ) : null}
      </div>

      <footer className="status-bar">
        <span className="status-left">{statusMessage}</span>
        <span className="status-right">
          {activeMode === "visual"
            ? `Visual · Markdown · UTF-8 · ${String(lineCount)} lines`
            : `Ln ${String(cursor.line)} · Markdown · UTF-8 · ${String(lineCount)} lines`}
        </span>
      </footer>

      {pendingAction !== null ? (
        <UnsavedChangesDialog
          onCancel={() => void confirmPendingAction("cancel")}
        >
          <h2>Unsaved changes</h2>
          <p>Save the current page before continuing?</p>
          <div className="dialog-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => void confirmPendingAction("save")}
            >
              Save and continue
            </button>
            <button
              type="button"
              onClick={() => void confirmPendingAction("discard")}
            >
              Discard changes
            </button>
            <button
              type="button"
              data-dialog-cancel
              onClick={() => void confirmPendingAction("cancel")}
            >
              Cancel
            </button>
          </div>
        </UnsavedChangesDialog>
      ) : null}

      {viewDocsPromptOpen ? (
        <UnsavedChangesDialog
          onCancel={() => void confirmViewDocumentation("cancel")}
        >
          <h2>Unsaved changes</h2>
          <p>
            The documentation viewer shows the saved version of this page. Save
            before opening, or continue with the last saved content.
          </p>
          <div className="dialog-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => void confirmViewDocumentation("save")}
            >
              Save and open
            </button>
            <button
              type="button"
              onClick={() => void confirmViewDocumentation("saved")}
            >
              Open saved version
            </button>
            <button
              type="button"
              data-dialog-cancel
              onClick={() => void confirmViewDocumentation("cancel")}
            >
              Cancel
            </button>
          </div>
        </UnsavedChangesDialog>
      ) : null}

      {buildUnsavedPromptOpen ? (
        <UnsavedChangesDialog
          onCancel={() => void confirmBuildUnsaved("cancel")}
        >
          <h2>Unsaved changes</h2>
          <p>
            Build and export use the last saved project. Save before building,
            or build the last saved version.
          </p>
          <div className="dialog-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => void confirmBuildUnsaved("save")}
            >
              Save and build
            </button>
            <button
              type="button"
              onClick={() => void confirmBuildUnsaved("saved")}
            >
              Build saved version
            </button>
            <button
              type="button"
              data-dialog-cancel
              onClick={() => void confirmBuildUnsaved("cancel")}
            >
              Cancel
            </button>
          </div>
        </UnsavedChangesDialog>
      ) : null}

      {assetPickerOpen ? (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={() => {
            setAssetPickerOpen(false);
          }}
        >
          <div
            className="dialog-card asset-picker-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Choose from assets"
            onClick={(event) => {
              event.stopPropagation();
            }}
          >
            <div className="asset-picker-header">
              <strong>Choose from assets</strong>
              <button
                type="button"
                className="icon-button"
                aria-label="Close asset picker"
                onClick={() => {
                  setAssetPickerOpen(false);
                }}
              >
                ×
              </button>
            </div>
            <input
              className="asset-picker-search"
              type="search"
              placeholder="Search images…"
              value={assetPickerQuery}
              onChange={(event) => {
                setAssetPickerQuery(event.target.value);
              }}
              autoFocus
            />
            <div className="asset-picker-grid">
              {filteredAssets.length === 0 ? (
                <p className="placeholder-copy">No matching images.</p>
              ) : (
                filteredAssets.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    className="asset-picker-item"
                    title={asset.name}
                    onClick={() => {
                      handleInsertAsset(asset);
                      setAssetPickerOpen(false);
                    }}
                  >
                    <img
                      alt={asset.name}
                      src={assetFileUrl(projectId ?? "", asset.id)}
                    />
                    <span>{asset.name}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      <FolderExportDialog
        open={folderDialogOpen}
        projectSlug={projectId}
        busy={folderExportBusy}
        confirmReplace={folderConfirmReplace}
        errorMessage={folderExportError}
        onCancel={closeFolderExportDialog}
        onExport={() => {
          void runFolderExport(false);
        }}
        onConfirmReplace={() => {
          void runFolderExport(true);
        }}
      />

      <CreateProjectDialog
        open={createDialogOpen}
        submitting={creatingProject}
        errorMessage={createProjectError}
        onClose={() => {
          if (!creatingProject) {
            setCreateDialogOpen(false);
            setCreateProjectError(null);
          }
        }}
        onSubmit={handleCreateProject}
      />

      <ImportProjectDialog
        open={importDialogOpen}
        validating={importValidating}
        importing={importingProject}
        preview={importPreview}
        errorMessage={importError}
        onClose={() => {
          if (!importValidating && !importingProject) {
            setImportDialogOpen(false);
            setImportPreview(null);
            setImportError(null);
          }
        }}
        onValidate={(file) => {
          void handleImportValidate(file);
        }}
        onImport={(input) => {
          void handleImportCommit(input);
        }}
      />
    </main>
  );
}

interface NavigationTreeProps {
  items: Page[];
  depth: number;
  parentId: string | null;
  navigation: Page[];
  expanded(pageId: string): boolean;
  draftCreate: DraftCreate | null;
  inlineCreateInputRef: RefObject<HTMLInputElement | null>;
  creatingPage: boolean;
  menuOpenId: string | null;
  selectedDocumentId: string | null;
  onSelectDocument(documentId: string): void;
  onToggleExpanded(pageId: string): void;
  onToggleMenu(nodeId: string): void;
  onBeginChildCreate(parentId: string): void;
  onBeginSiblingCreate(afterId: string, parentId: string | null): void;
  onDraftCreateChange(title: string): void;
  onDraftCreateCancel(): void;
  onDraftCreateSubmit(): void;
  onRenamePage(page: Page): void;
  onDuplicatePage(page: Page): void;
  onDeletePage(page: Page): void;
  onMovePage(page: Page): void;
  onReorderPage(page: Page, direction: -1 | 1): void;
}

function NavigationTree({
  items,
  depth,
  parentId,
  navigation,
  expanded,
  draftCreate,
  inlineCreateInputRef,
  creatingPage,
  menuOpenId,
  selectedDocumentId,
  onSelectDocument,
  onToggleExpanded,
  onToggleMenu,
  onBeginChildCreate,
  onBeginSiblingCreate,
  onDraftCreateChange,
  onDraftCreateCancel,
  onDraftCreateSubmit,
  onRenamePage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  onReorderPage,
}: NavigationTreeProps) {
  const rows: ReactNode[] = [];

  for (const item of items) {
    const children = item.children ?? [];
    const hasChildren = children.length > 0;
    const isOpen = expanded(item.id);
    const location = findLocation(navigation, item.id);
    const siblingCount =
      location === undefined
        ? 0
        : location.parentId === null
          ? navigation.length
          : (findPage(navigation, location.parentId)?.children?.length ?? 0);
    const canMoveUp = location !== undefined && location.index > 0;
    const canMoveDown =
      location !== undefined && location.index < siblingCount - 1;
    const canAddSubpage = depth < MAX_PAGE_DEPTH;

    const childDraftActive =
      draftCreate?.mode === "child" && draftCreate.parentId === item.id;
    const showNestedTree = (hasChildren && isOpen) || childDraftActive;

    rows.push(
      <li key={item.id} className="tree-item">
        <PageRow
          listParentId={parentId}
          page={item}
          hasChildren={hasChildren}
          isOpen={isOpen}
          selectedDocumentId={selectedDocumentId}
          menuOpenId={menuOpenId}
          canAddSubpage={canAddSubpage}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          onSelectDocument={onSelectDocument}
          onToggleExpanded={onToggleExpanded}
          onToggleMenu={onToggleMenu}
          onBeginChildCreate={onBeginChildCreate}
          onBeginSiblingCreate={onBeginSiblingCreate}
          onRenamePage={onRenamePage}
          onDuplicatePage={onDuplicatePage}
          onDeletePage={onDeletePage}
          onMovePage={onMovePage}
          onReorderPage={onReorderPage}
        />
        {showNestedTree ? (
          <NavigationTree
            items={hasChildren && isOpen ? children : []}
            depth={depth + 1}
            parentId={item.id}
            navigation={navigation}
            expanded={expanded}
            draftCreate={draftCreate}
            inlineCreateInputRef={inlineCreateInputRef}
            creatingPage={creatingPage}
            menuOpenId={menuOpenId}
            selectedDocumentId={selectedDocumentId}
            onSelectDocument={onSelectDocument}
            onToggleExpanded={onToggleExpanded}
            onToggleMenu={onToggleMenu}
            onBeginChildCreate={onBeginChildCreate}
            onBeginSiblingCreate={onBeginSiblingCreate}
            onDraftCreateChange={onDraftCreateChange}
            onDraftCreateCancel={onDraftCreateCancel}
            onDraftCreateSubmit={onDraftCreateSubmit}
            onRenamePage={onRenamePage}
            onDuplicatePage={onDuplicatePage}
            onDeletePage={onDeletePage}
            onMovePage={onMovePage}
            onReorderPage={onReorderPage}
          />
        ) : null}
      </li>,
    );

    if (
      draftCreate?.mode === "sibling" &&
      draftCreate.afterId === item.id &&
      draftCreate.parentId === parentId
    ) {
      rows.push(
        <li key={`create-after-${item.id}`} className="tree-item">
          <InlineCreateRow
            draftCreate={draftCreate}
            depth={depth}
            inlineCreateInputRef={inlineCreateInputRef}
            creatingPage={creatingPage}
            onDraftCreateChange={onDraftCreateChange}
            onDraftCreateCancel={onDraftCreateCancel}
            onDraftCreateSubmit={onDraftCreateSubmit}
          />
        </li>,
      );
    }
  }

  const showChildDraft =
    draftCreate?.mode === "child" && draftCreate.parentId === parentId;

  const showRootDraftEnd =
    draftCreate?.mode === "root" && parentId === null && items.length > 0;

  return (
    <ul className="tree-list">
      {rows}
      {showChildDraft ? (
        <li className="tree-item">
          <InlineCreateRow
            draftCreate={draftCreate}
            depth={depth + 1}
            inlineCreateInputRef={inlineCreateInputRef}
            creatingPage={creatingPage}
            onDraftCreateChange={onDraftCreateChange}
            onDraftCreateCancel={onDraftCreateCancel}
            onDraftCreateSubmit={onDraftCreateSubmit}
          />
        </li>
      ) : null}
      {showRootDraftEnd ? (
        <li className="tree-item">
          <InlineCreateRow
            draftCreate={draftCreate}
            depth={1}
            inlineCreateInputRef={inlineCreateInputRef}
            creatingPage={creatingPage}
            onDraftCreateChange={onDraftCreateChange}
            onDraftCreateCancel={onDraftCreateCancel}
            onDraftCreateSubmit={onDraftCreateSubmit}
          />
        </li>
      ) : null}
    </ul>
  );
}

interface PageRowProps {
  listParentId: string | null;
  page: Page;
  hasChildren: boolean;
  isOpen: boolean;
  selectedDocumentId: string | null;
  menuOpenId: string | null;
  canAddSubpage: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onSelectDocument(documentId: string): void;
  onToggleExpanded(pageId: string): void;
  onToggleMenu(nodeId: string): void;
  onBeginChildCreate(parentId: string): void;
  onBeginSiblingCreate(afterId: string, parentId: string | null): void;
  onRenamePage(page: Page): void;
  onDuplicatePage(page: Page): void;
  onDeletePage(page: Page): void;
  onMovePage(page: Page): void;
  onReorderPage(page: Page, direction: -1 | 1): void;
}

function PageRow({
  listParentId,
  page,
  hasChildren,
  isOpen,
  selectedDocumentId,
  menuOpenId,
  canAddSubpage,
  canMoveUp,
  canMoveDown,
  onSelectDocument,
  onToggleExpanded,
  onToggleMenu,
  onBeginChildCreate,
  onBeginSiblingCreate,
  onRenamePage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  onReorderPage,
}: PageRowProps) {
  return (
    <div
      className={`tree-row ${selectedDocumentId === page.id ? "is-selected" : ""}`}
    >
      {hasChildren ? (
        <button
          type="button"
          className="tree-expand-toggle"
          aria-expanded={isOpen}
          aria-label={isOpen ? "Collapse section" : "Expand section"}
          onClick={(event) => {
            event.stopPropagation();
            onToggleExpanded(page.id);
          }}
        >
          {isOpen ? "▾" : "▸"}
        </button>
      ) : (
        <span className="tree-expand-spacer" aria-hidden="true" />
      )}
      <button
        type="button"
        className="tree-title"
        onClick={() => onSelectDocument(page.id)}
      >
        {page.title}
      </button>
      <div className="tree-row-actions">
        <button
          type="button"
          className="icon-button tree-add-button"
          title="Add subpage"
          aria-label={`Add subpage under ${page.title}`}
          disabled={!canAddSubpage}
          onClick={(event) => {
            event.stopPropagation();
            onBeginChildCreate(page.id);
          }}
        >
          +
        </button>
        <div className="tree-menu-wrap">
          <button
            type="button"
            className="icon-button menu-trigger"
            aria-label={`Actions for ${page.title}`}
            aria-expanded={menuOpenId === page.id}
            onClick={(event) => {
              event.stopPropagation();
              onToggleMenu(page.id);
            }}
          >
            ···
          </button>
          {menuOpenId === page.id ? (
            <div
              className="context-menu ld-menu"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                disabled={!canAddSubpage}
                onClick={() => {
                  onToggleMenu(page.id);
                  onBeginChildCreate(page.id);
                }}
              >
                Add subpage
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleMenu(page.id);
                  onBeginSiblingCreate(page.id, listParentId);
                }}
              >
                Add sibling
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleMenu(page.id);
                  onRenamePage(page);
                }}
              >
                Rename
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleMenu(page.id);
                  onDuplicatePage(page);
                }}
              >
                Duplicate
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleMenu(page.id);
                  onMovePage(page);
                }}
              >
                Move to
              </button>
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={() => {
                  onToggleMenu(page.id);
                  onReorderPage(page, -1);
                }}
              >
                Move up
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={() => {
                  onToggleMenu(page.id);
                  onReorderPage(page, 1);
                }}
              >
                Move down
              </button>
              <button
                type="button"
                className="danger-action"
                onClick={() => {
                  onToggleMenu(page.id);
                  onDeletePage(page);
                }}
              >
                Delete
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

interface InlineCreateRowProps {
  draftCreate: DraftCreate;
  depth: number;
  inlineCreateInputRef: RefObject<HTMLInputElement | null>;
  creatingPage: boolean;
  onDraftCreateChange(title: string): void;
  onDraftCreateCancel(): void;
  onDraftCreateSubmit(): void;
}

function InlineCreateRow({
  draftCreate,
  depth,
  inlineCreateInputRef,
  creatingPage,
  onDraftCreateChange,
  onDraftCreateCancel,
  onDraftCreateSubmit,
}: InlineCreateRowProps) {
  return (
    <div
      className="tree-row tree-inline-create"
      style={{ paddingLeft: `${String(Math.max(0, depth - 1) * 0.9)}rem` }}
    >
      <span className="tree-expand-spacer" aria-hidden="true" />
      <input
        ref={inlineCreateInputRef}
        className="tree-inline-create-input"
        value={draftCreate.title}
        disabled={creatingPage}
        aria-label="New page title"
        onChange={(event) => onDraftCreateChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onDraftCreateSubmit();
          }
        }}
        onClick={(event) => event.stopPropagation()}
      />
      <button
        type="button"
        className="icon-button tree-cancel-create"
        aria-label="Cancel page creation"
        title="Cancel (Esc)"
        disabled={creatingPage}
        onClick={onDraftCreateCancel}
      >
        ×
      </button>
    </div>
  );
}

function flattenPages(items: Page[]): Page[] {
  return items.flatMap((page) => [page, ...flattenPages(page.children ?? [])]);
}

function findPage(items: Page[], pageId: string): Page | undefined {
  for (const page of items) {
    if (page.id === pageId) {
      return page;
    }

    const nested = findPage(page.children ?? [], pageId);
    if (nested !== undefined) {
      return nested;
    }
  }

  return undefined;
}

function findLocation(
  items: Page[],
  pageId: string,
  parentId: string | null = null,
): { parentId: string | null; index: number } | undefined {
  for (const [index, page] of items.entries()) {
    if (page.id === pageId) {
      return { parentId, index };
    }

    const nested = findLocation(page.children ?? [], pageId, page.id);
    if (nested !== undefined) {
      return nested;
    }
  }

  return undefined;
}

function buildBreadcrumbs(items: Page[], pageId: string): Page[] {
  for (const page of items) {
    if (page.id === pageId) {
      return [page];
    }

    const nested = buildBreadcrumbs(page.children ?? [], pageId);
    if (nested.length > 0) {
      return [page, ...nested];
    }
  }

  return [];
}

function collectAncestorIds(items: Page[], pageId: string): string[] {
  for (const page of items) {
    if (page.id === pageId) {
      return [];
    }

    if (findPage(page.children ?? [], pageId) !== undefined) {
      return [page.id, ...collectAncestorIds(page.children ?? [], pageId)];
    }
  }

  return [];
}

function pageDepth(
  items: Page[],
  pageId: string,
  depth = 1,
): number | undefined {
  for (const page of items) {
    if (page.id === pageId) {
      return depth;
    }

    const nested = pageDepth(page.children ?? [], pageId, depth + 1);
    if (nested !== undefined) {
      return nested;
    }
  }

  return undefined;
}

function collectDescendantIds(page: Page): string[] {
  const ids = [page.id];
  for (const child of page.children ?? []) {
    ids.push(...collectDescendantIds(child));
  }
  return ids;
}

function findFirstPage(items: Page[]): Page | undefined {
  const first = items[0];
  return first;
}

function saveLabel(saveState: SaveState): string {
  switch (saveState) {
    case "loading":
      return "Loading";
    case "saved":
      return "Saved";
    case "unsaved":
      return "Unsaved changes";
    case "saving":
      return "Saving...";
    case "failed":
      return "Save failed";
    case "conflict":
      return "Conflict detected";
  }
}

function saveButtonLabel(saveState: SaveState): string {
  switch (saveState) {
    case "saving":
      return "Saving";
    case "failed":
    case "conflict":
      return "Retry";
    default:
      return "Save";
  }
}

function savePillClass(
  saveState: SaveState,
  hasUnsavedChanges: boolean,
): string {
  if (saveState === "failed" || saveState === "conflict") {
    return "is-failed";
  }
  if (saveState === "saving" || saveState === "loading") {
    return "is-saving";
  }
  if (saveState === "unsaved" || hasUnsavedChanges) {
    return "is-unsaved";
  }
  return "is-saved";
}

function EditorModeIcon({ mode }: { mode: WorkspaceMode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {mode === "visual" ? (
        <path d="m13.5 6.5 4 4M5 19l1-5L16 4a2.8 2.8 0 0 1 4 4L10 18l-5 1Z" />
      ) : (
        <path d="M3 5h18v14H3zM12 5v14M8.5 9.5 6 12l2.5 2.5M15 10h3m-3 4h3" />
      )}
    </svg>
  );
}

function CubeHeaderIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 2.5 20 7v10l-8 4.5L4 17V7l8-4.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M12 12.5 20 7M12 12.5 4 7M12 12.5V22"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M12 2.5v2.25M12 19.25V21.5M4.75 4.75l1.6 1.6M17.65 17.65l1.6 1.6M2.5 12h2.25M19.25 12H21.5M4.75 19.25l1.6-1.6M17.65 6.35l1.6-1.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M20.5 14.3A7.8 7.8 0 0 1 9.7 3.5 8.5 8.5 0 1 0 20.5 14.3Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 16V5M8 9l4-4 4 4M5 19h14"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 3h4l.6 2.4a7 7 0 0 1 1.6.9l2.4-.7 2 3.5-1.8 1.8a7 7 0 0 1 0 2.2l1.8 1.8-2 3.5-2.4-.7a7 7 0 0 1-1.6.9L14 21h-4l-.6-2.4a7 7 0 0 1-1.6-.9l-2.4.7-2-3.5 1.8-1.8a7 7 0 0 1 0-2.2L3.4 9.1l2-3.5 2.4.7a7 7 0 0 1 1.6-.9L10 3Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function ImagesIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="3"
        y="5"
        width="18"
        height="14"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <circle cx="9" cy="10" r="1.5" fill="currentColor" />
      <path
        d="m7 17 4-4 3 3 2-2 3 3"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M10 13a5 5 0 0 0 7.07 0l1.41-1.41a5 5 0 1 0-7.07-7.07L10 5.93"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M14 11a5 5 0 0 0-7.07 0L5.52 12.4a5 5 0 0 0 7.07 7.07L14 18.07"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SaveIcon() {
  return (
    <svg
      className="document-save-icon"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3.5 2.5h7.2L13.5 5.3v8.2h-11V2.5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M5 2.5v3.5h5V2.5M5 13.5v-4h6v4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatBytes(size: number): string {
  if (size < 1024) {
    return `${String(size)} B`;
  }

  return `${(size / 1024).toFixed(1)} KB`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "An unexpected error occurred";
}
