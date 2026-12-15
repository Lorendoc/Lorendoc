/* eslint-disable @typescript-eslint/unbound-method */
import { useId, useRef, useState } from "react";

import type { ImportValidatePayload } from "../client/api";
import { validateProjectSlug, validateProjectTitle } from "../projectSlug";

interface ImportProjectDialogProps {
  open: boolean;
  validating: boolean;
  importing: boolean;
  preview: ImportValidatePayload | null;
  errorMessage: string | null;
  onClose: () => void;
  onValidate(file: File): void;
  onImport(input: { title: string; slug: string }): void;
}

export function ImportProjectDialog({
  open,
  validating,
  importing,
  preview,
  errorMessage,
  onClose,
  onValidate,
  onImport,
}: ImportProjectDialogProps) {
  const titleId = useId();
  const slugId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  if (!open) {
    return null;
  }

  const busy = validating || importing;
  const displayError = localError ?? errorMessage;

  function acceptFile(file: File | undefined): void {
    if (file === undefined || busy) {
      return;
    }
    setLocalError(null);
    onValidate(file);
  }

  function handleImport(): void {
    if (preview === null || busy) {
      return;
    }
    const titleError = validateProjectTitle(
      title.length > 0 ? title : preview.projectName,
    );
    if (titleError !== null) {
      setLocalError(titleError);
      return;
    }
    const nextSlug = (slug.length > 0 ? slug : preview.suggestedSlug)
      .trim()
      .toLowerCase();
    const slugError = validateProjectSlug(nextSlug);
    if (slugError !== null) {
      setLocalError(slugError);
      return;
    }
    setLocalError(null);
    onImport({
      title: (title.length > 0 ? title : preview.projectName).trim(),
      slug: nextSlug,
    });
  }

  const resolvedTitle = title.length > 0 ? title : (preview?.projectName ?? "");
  const resolvedSlug = slug.length > 0 ? slug : (preview?.suggestedSlug ?? "");

  return (
    <div className="dialog-backdrop" role="presentation">
      <section
        className="dialog-card import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-project-title"
      >
        <header className="build-dialog-header">
          <h2 id="import-project-title">Import project</h2>
          <button
            type="button"
            className="ghost-button build-dialog-close"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <input
          ref={fileInputRef}
          hidden
          type="file"
          accept=".zip,application/zip"
          onChange={(event) => {
            acceptFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />

        {preview === null ? (
          <>
            <button
              type="button"
              className={`import-dropzone ${dragOver ? "is-dragover" : ""}`}
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => {
                setDragOver(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragOver(false);
                acceptFile(event.dataTransfer.files[0]);
              }}
            >
              {validating ? (
                <span>Validating archive...</span>
              ) : (
                <>
                  <strong>Drop ZIP archive here</strong>
                  <span className="import-dropzone-action">
                    Select ZIP file
                  </span>
                  <span>Import a previously exported Lorendoc project.</span>
                </>
              )}
            </button>
            {displayError !== null ? (
              <p className="form-error" role="alert">
                {displayError}
              </p>
            ) : null}
            <div className="dialog-actions">
              <button
                type="button"
                className="ghost-button"
                disabled={busy}
                onClick={onClose}
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="import-preview-file" role="status">
              <span aria-hidden="true">✓</span>
              <div>
                <strong>{preview.archiveName}</strong>
                <p className="build-dialog-ok">Valid Lorendoc project</p>
              </div>
            </div>

            <label className="field-label" htmlFor={titleId}>
              Project name
            </label>
            <input
              id={titleId}
              value={resolvedTitle}
              disabled={busy}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />

            <label className="field-label" htmlFor={slugId}>
              Project slug
            </label>
            <input
              id={slugId}
              value={resolvedSlug}
              disabled={busy}
              onChange={(event) => {
                setSlug(event.target.value.toLowerCase());
              }}
            />

            <div className="import-stats">
              <div>
                <strong>{preview.pageCount}</strong>
                <span>Pages</span>
              </div>
              <div>
                <strong>{preview.assetCount}</strong>
                <span>Assets</span>
              </div>
            </div>

            {displayError !== null ? (
              <p className="form-error" role="alert">
                {displayError}
              </p>
            ) : null}

            <div className="dialog-actions">
              <button
                type="button"
                className="ghost-button"
                disabled={busy}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={handleImport}
              >
                {importing ? "Importing..." : "Import project"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
