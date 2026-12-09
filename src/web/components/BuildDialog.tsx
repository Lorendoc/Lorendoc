import type { BuildDiagnosticPayload, BuildResultPayload } from "../client/api";

export type BuildDialogPhase =
  "ready" | "building" | "completed" | "completed_with_warnings" | "failed";

interface BuildDialogProps {
  open: boolean;
  projectTitle: string;
  outputDirectory: string;
  phase: BuildDialogPhase;
  result: BuildResultPayload | null;
  onClose: () => void;
  onBuild: () => void;
  onPreviewBuild: () => void;
}

export function BuildDialog({
  open,
  projectTitle,
  outputDirectory,
  phase,
  result,
  onClose,
  onBuild,
  onPreviewBuild,
}: BuildDialogProps) {
  if (!open) {
    return null;
  }

  const showPreview =
    (phase === "completed" ||
      phase === "completed_with_warnings" ||
      (phase === "failed" && (result?.hasPreviousBuild ?? false))) &&
    (result?.hasPreviousBuild === true ||
      phase === "completed" ||
      phase === "completed_with_warnings");

  return (
    <div className="dialog-backdrop" role="presentation">
      <section
        className="dialog-card build-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="build-dialog-title"
      >
        <header className="build-dialog-header">
          <div>
            <h2 id="build-dialog-title">
              <CubeIcon /> Build documentation
            </h2>
            <p className="build-dialog-subtitle">
              Generate a standalone static website.
            </p>
          </div>
          <button
            type="button"
            className="ghost-button build-dialog-close"
            aria-label="Close"
            onClick={onClose}
            disabled={phase === "building"}
          >
            ×
          </button>
        </header>

        <dl className="build-dialog-meta">
          <div>
            <dt>Project</dt>
            <dd>{projectTitle}</dd>
          </div>
          <div>
            <dt>URL format</dt>
            <dd>Clean URLs</dd>
          </div>
        </dl>

        <div className="build-dialog-output">
          <p className="build-dialog-label">Output directory</p>
          <code>{outputDirectory}</code>
        </div>

        <p className="build-dialog-tip">
          Only saved documents will be included in the build.
        </p>

        {phase === "building" ? (
          <div className="build-dialog-status is-building" role="status">
            <span className="build-spinner" aria-hidden="true" />
            <div>
              <strong>Building documentation...</strong>
              <p>Compiling pages and preparing static resources.</p>
            </div>
          </div>
        ) : null}

        {phase === "completed" || phase === "completed_with_warnings" ? (
          <div className="build-dialog-status is-success" role="status">
            <span aria-hidden="true">✓</span>
            <div>
              <strong>
                {phase === "completed_with_warnings"
                  ? "Build completed with warnings"
                  : "Build completed successfully"}
              </strong>
              {result !== null ? (
                <div className="build-dialog-stats">
                  <div>
                    <strong>{result.pageCount}</strong>
                    <span>Pages</span>
                  </div>
                  <div>
                    <strong>{result.assetCount}</strong>
                    <span>Assets</span>
                  </div>
                  <div>
                    <strong>{formatDuration(result.durationMs)}</strong>
                    <span>Duration</span>
                  </div>
                </div>
              ) : null}
              {result !== null && result.warnings.length === 0 ? (
                <p className="build-dialog-ok">No errors or warnings.</p>
              ) : null}
              {result !== null && result.warnings.length > 0 ? (
                <DiagnosticList
                  title="Warnings"
                  items={result.warnings}
                  tone="warning"
                />
              ) : null}
            </div>
          </div>
        ) : null}

        {phase === "failed" && result !== null ? (
          <div className="build-dialog-status is-failed" role="alert">
            <span aria-hidden="true">!</span>
            <div>
              <strong>Build failed</strong>
              <DiagnosticList
                title="Errors"
                items={result.errors}
                tone="error"
              />
              {result.hasPreviousBuild ? (
                <p className="build-dialog-ok">
                  Previous successful build is preserved.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="dialog-actions build-dialog-actions">
          {phase === "ready" ? (
            <>
              <button type="button" className="ghost-button" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={onBuild}
              >
                <CubeIcon /> Build project
              </button>
            </>
          ) : null}

          {phase === "building" ? (
            <button type="button" className="primary-button" disabled>
              <span className="build-spinner" aria-hidden="true" /> Building...
            </button>
          ) : null}

          {phase === "completed" ||
          phase === "completed_with_warnings" ||
          phase === "failed" ? (
            <>
              {showPreview ? (
                <button
                  type="button"
                  className="ghost-button"
                  onClick={onPreviewBuild}
                >
                  Preview build
                </button>
              ) : null}
              <button type="button" className="ghost-button" onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={onBuild}
              >
                {phase === "failed" ? "Try again" : "Build again"}
              </button>
            </>
          ) : null}
        </div>
      </section>
    </div>
  );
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

  return (
    <div className={`build-diagnostic-list is-${tone}`}>
      <p className="visually-hidden">{title}</p>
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
    </div>
  );
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) {
    return `${String(durationMs)}ms`;
  }
  return `${(durationMs / 1000).toFixed(1)}s`;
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
