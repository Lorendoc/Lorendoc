import type {
  BuildDiagnosticPayload,
  BuildReportPayload,
  BuildResultPayload,
} from "../client/api";

export type BuildExportPhase =
  | "loading"
  | "ready"
  | "building"
  | "completed"
  | "completed_with_warnings"
  | "failed";

interface BuildExportPanelProps {
  projectTitle: string;
  projectSlug: string | null;
  phase: BuildExportPhase;
  report: BuildReportPayload | null;
  result: BuildResultPayload | null;
  hasUnsavedChanges: boolean;
  folderExportBusy: boolean;
  folderExportMessage: string | null;
  onBackToEditor: () => void;
  onBuild: () => void;
  onPreviewBuild: () => void;
  onDownloadZip: () => void;
  onExportFolder: () => void;
  onCopyPath: (path: string) => void;
}

export function BuildExportPanel({
  projectTitle,
  projectSlug,
  phase,
  report,
  result,
  hasUnsavedChanges,
  folderExportBusy,
  folderExportMessage,
  onBackToEditor,
  onBuild,
  onPreviewBuild,
  onDownloadZip,
  onExportFolder,
  onCopyPath,
}: BuildExportPanelProps) {
  const successful = report?.lastSuccessfulBuild ?? null;
  const attempt = report?.lastBuildAttempt ?? null;
  const buildAvailable = report?.buildAvailable === true;
  const freshness = report?.freshness ?? "not_built";
  const outputDirectory =
    report?.outputDirectory ??
    (projectSlug === null ? "data/builds/" : `data/builds/${projectSlug}/`);

  const showBuildCard = buildAvailable && successful !== null;
  const showUnknownBuild = buildAvailable && successful === null;
  const noBuilds = !buildAvailable && freshness === "not_built";
  const building = phase === "building";
  const failed =
    !building &&
    (phase === "failed" ||
      attempt?.status === "failed" ||
      (result?.status === "failed" && result.errors.length > 0));
  const failedErrors =
    result?.errors ?? attempt?.errors ?? report?.errors ?? [];
  const warningItems =
    result?.warnings ?? successful?.warnings ?? report?.warnings ?? [];

  const canPreview = buildAvailable;
  const canExport = buildAvailable;
  const primaryLabel = noBuilds
    ? "Build project"
    : building
      ? "Building..."
      : "Rebuild";

  return (
    <section className="build-export-workspace" aria-label="Build and export">
      <div className="build-export-workspace-inner">
        <header className="build-export-workspace-header">
          <div>
            <h2 id="build-export-title">Build & Export</h2>
            <p className="build-export-workspace-subtitle">
              Manage your static documentation website.
            </p>
          </div>
          <button
            type="button"
            className="ghost-button build-export-back"
            onClick={onBackToEditor}
            disabled={building}
          >
            ← Editor
          </button>
        </header>

        {hasUnsavedChanges ? (
          <p className="build-dialog-unsaved" role="status">
            You have unsaved editor changes. Build and export use the last saved
            project and the last successful build.
          </p>
        ) : null}

        {phase === "loading" ? (
          <div className="build-dialog-status" role="status">
            <span className="build-spinner" aria-hidden="true" />
            <div>
              <strong>Loading build status...</strong>
            </div>
          </div>
        ) : null}

        {noBuilds && phase !== "loading" && !building ? (
          <div className="build-dialog-empty" role="status">
            <CubeIcon />
            <div>
              <strong>No builds yet</strong>
              <p>Build your documentation to create a static website.</p>
            </div>
          </div>
        ) : null}

        {showBuildCard ? (
          <section
            className="build-dialog-card"
            aria-label="Last successful build"
          >
            <div className="build-dialog-card-header">
              <h3>Last successful build</h3>
              <FreshnessBadge freshness={freshness} />
            </div>
            <div className="build-dialog-status is-success" role="status">
              <span aria-hidden="true">✓</span>
              <div>
                <strong>
                  {phase === "completed_with_warnings" ||
                  successful.warnings.length > 0
                    ? "Build completed with warnings"
                    : "Build successful"}
                </strong>
                <p>{formatBuildDate(successful.builtAt)}</p>
              </div>
            </div>
            <div className="build-dialog-stats">
              <div>
                <strong>{successful.pageCount}</strong>
                <span>Pages</span>
              </div>
              <div>
                <strong>{successful.assetCount}</strong>
                <span>Assets</span>
              </div>
              <div>
                <strong>{formatBytes(successful.sizeBytes)}</strong>
                <span>Total size</span>
              </div>
              <div>
                <strong>{formatDuration(successful.durationMs)}</strong>
                <span>Build time</span>
              </div>
            </div>
            <p className="build-dialog-label">Output directory</p>
            <div className="build-dialog-output">
              <code>{outputDirectory}</code>
              <button
                type="button"
                className="ghost-button build-copy-button"
                aria-label="Copy output directory"
                onClick={() => {
                  onCopyPath(outputDirectory);
                }}
              >
                Copy
              </button>
            </div>
            {freshness === "outdated" ? (
              <p className="build-dialog-outdated" role="status">
                <span aria-hidden="true">⚠</span>
                Documentation has changed since the last build.
              </p>
            ) : null}
            {warningItems.length > 0 ? (
              <DiagnosticList
                title="Warnings"
                items={warningItems}
                tone="warning"
              />
            ) : null}
          </section>
        ) : null}

        {showUnknownBuild ? (
          <section className="build-dialog-card" aria-label="Existing build">
            <div className="build-dialog-card-header">
              <h3>Existing build</h3>
              <span className="build-freshness-badge is-unknown">Unknown</span>
            </div>
            <p className="build-dialog-tip">
              A build directory is available, but metadata is incomplete.
              Preview and export remain available.
            </p>
            <p className="build-dialog-label">Output directory</p>
            <div className="build-dialog-output">
              <code>{outputDirectory}</code>
              <button
                type="button"
                className="ghost-button build-copy-button"
                aria-label="Copy output directory"
                onClick={() => {
                  onCopyPath(outputDirectory);
                }}
              >
                Copy
              </button>
            </div>
          </section>
        ) : null}

        {building ? (
          <div className="build-dialog-status is-building" role="status">
            <span className="build-spinner" aria-hidden="true" />
            <div>
              <strong>Building documentation...</strong>
              <p>Compiling pages and preparing static resources.</p>
            </div>
          </div>
        ) : null}

        {failed && failedErrors.length > 0 ? (
          <div className="build-dialog-status is-failed" role="alert">
            <span aria-hidden="true">!</span>
            <div>
              <strong>Latest build failed</strong>
              {buildAvailable ? (
                <p className="build-dialog-ok">
                  Previous successful build is still available for export.
                </p>
              ) : null}
              <DiagnosticList
                title="Errors"
                items={failedErrors}
                tone="error"
              />
            </div>
          </div>
        ) : null}

        <div className="dialog-actions build-dialog-actions">
          <button
            type="button"
            className="ghost-button"
            disabled={!canPreview || building}
            onClick={onPreviewBuild}
          >
            Preview build
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={building || phase === "loading"}
            onClick={onBuild}
          >
            {building ? (
              <>
                <span className="build-spinner" aria-hidden="true" />{" "}
                Building...
              </>
            ) : (
              <>
                {noBuilds ? <CubeIcon /> : <RefreshIcon />} {primaryLabel}
              </>
            )}
          </button>
        </div>

        <section className="build-export-section" aria-label="Export website">
          <p className="section-label">Export website</p>
          <div className="build-export-grid">
            <button
              type="button"
              className="build-export-card"
              disabled={!canExport || building}
              onClick={onDownloadZip}
            >
              <span className="build-export-icon" aria-hidden="true">
                <FileArchiveIcon />
              </span>
              <span className="build-export-copy">
                <strong>Download ZIP</strong>
                <span>Ready-to-deploy website</span>
              </span>
              <span className="build-export-card-action">Download</span>
            </button>
            <button
              type="button"
              className="build-export-card"
              disabled={!canExport || building || folderExportBusy}
              onClick={onExportFolder}
            >
              <span className="build-export-icon" aria-hidden="true">
                <FolderIcon />
              </span>
              <span className="build-export-copy">
                <strong>Export to folder</strong>
                <span>Copy to a server directory</span>
              </span>
              <span className="build-export-card-action">Export ›</span>
            </button>
          </div>
          {folderExportMessage !== null ? (
            <p className="build-dialog-ok" role="status">
              {folderExportMessage}
            </p>
          ) : null}
          <p className="visually-hidden">{projectTitle}</p>
        </section>
      </div>
    </section>
  );
}

function FreshnessBadge({
  freshness,
}: {
  freshness: BuildReportPayload["freshness"];
}) {
  if (freshness === "up_to_date") {
    return <span className="build-freshness-badge is-current">Up to date</span>;
  }
  if (freshness === "outdated") {
    return <span className="build-freshness-badge is-outdated">Outdated</span>;
  }
  if (freshness === "unknown") {
    return <span className="build-freshness-badge is-unknown">Unknown</span>;
  }
  return null;
}

function DiagnosticList({
  title,
  items,
  tone,
}: {
  title: string;
  items: BuildDiagnosticPayload[];
  tone: "error" | "warning";
}) {
  if (items.length === 0) {
    return null;
  }

  const collapsible = items.length > 3;
  const list = (
    <ul>
      {items.map((item, index) => (
        <li key={`${item.code}-${String(index)}`}>
          <strong>{item.code}</strong>
          {item.sourceFile !== undefined ? (
            <span>
              {item.sourceFile}
              {item.line !== undefined ? `:${String(item.line)}` : ""}
            </span>
          ) : null}
          <span>{item.message}</span>
        </li>
      ))}
    </ul>
  );

  if (!collapsible) {
    return (
      <div className={`build-diagnostic-list is-${tone}`}>
        <p className="visually-hidden">{title}</p>
        {list}
      </div>
    );
  }

  return (
    <details
      className={`build-diagnostic-list is-${tone}`}
      open={tone === "error"}
    >
      <summary>
        {title} ({items.length})
      </summary>
      {list}
    </details>
  );
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) {
    return `${String(durationMs)}ms`;
  }
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatBuildDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) {
    return "Unknown date";
  }
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function CubeIcon() {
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

function RefreshIcon() {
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
        d="M4 12a8 8 0 0 1 13.66-5.66M20 12a8 8 0 0 1-13.66 5.66"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M18 2v5h-5M6 22v-5h5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FileArchiveIcon() {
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
        d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M14 3v5h5M10 11h2M10 14h2M10 17h2"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FolderIcon() {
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
        d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}
