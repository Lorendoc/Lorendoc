interface FolderExportDialogProps {
  open: boolean;
  projectSlug: string | null;
  busy: boolean;
  confirmReplace: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onExport: () => void;
  onConfirmReplace: () => void;
}

export function FolderExportDialog({
  open,
  projectSlug,
  busy,
  confirmReplace,
  errorMessage,
  onCancel,
  onExport,
  onConfirmReplace,
}: FolderExportDialogProps) {
  if (!open) {
    return null;
  }

  const destination =
    projectSlug === null ? "data/exports/" : `data/exports/${projectSlug}/`;

  return (
    <div className="dialog-backdrop" role="presentation">
      <section
        className="dialog-card folder-export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-export-title"
      >
        <h2 id="folder-export-title">Export to folder</h2>
        <p className="build-dialog-tip">
          Exports the last successful build to a directory on the Lorendoc
          server.
        </p>
        <p className="build-dialog-label">Destination</p>
        <code className="folder-export-destination">{destination}</code>

        {confirmReplace ? (
          <p className="folder-export-warning" role="alert">
            Destination already exists. Replace the previous export?
          </p>
        ) : null}

        {errorMessage !== null && !confirmReplace ? (
          <p className="form-error" role="alert">
            {errorMessage}
          </p>
        ) : null}

        <div className="dialog-actions">
          <button
            type="button"
            className="ghost-button"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={confirmReplace ? onConfirmReplace : onExport}
          >
            {busy
              ? "Exporting..."
              : confirmReplace
                ? "Replace and export"
                : "Export"}
          </button>
        </div>
      </section>
    </div>
  );
}
