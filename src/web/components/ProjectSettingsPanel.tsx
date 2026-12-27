/* eslint-disable @typescript-eslint/unbound-method */
import { useId, useState } from "react";

import { validateProjectSlug, validateProjectTitle } from "../projectSlug";
import { slugify } from "../slugify";
import type { ProjectRecord } from "../types";
import { AppearanceSettings } from "./AppearanceSettings";

interface ProjectSettingsPanelProps {
  project: ProjectRecord;
  saving: boolean;
  deleting: boolean;
  exporting: boolean;
  errorMessage: string | null;
  onSave(input: { title: string; slug: string }): void;
  onAppearanceSaved(project: ProjectRecord): void;
  onDelete(confirmedSlug: string): void;
  onExportProject(): void;
  onClose(): void;
}

function ProjectSettingsForm({
  project,
  saving,
  deleting,
  exporting,
  errorMessage,
  onSave,
  onAppearanceSaved,
  onDelete,
  onExportProject,
  onClose,
}: ProjectSettingsPanelProps) {
  const titleId = useId();
  const slugId = useId();
  const confirmId = useId();
  const [title, setTitle] = useState(project.title);
  const [slug, setSlug] = useState(project.slug);
  const [slugTouched, setSlugTouched] = useState(false);
  const [confirmSlug, setConfirmSlug] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  function handleSave(event: { preventDefault(): void }): void {
    event.preventDefault();
    if (saving || deleting) {
      return;
    }

    const titleError = validateProjectTitle(title);
    if (titleError !== null) {
      setLocalError(titleError);
      return;
    }

    const nextSlug = slug.trim().toLowerCase();
    const slugError = validateProjectSlug(nextSlug);
    if (slugError !== null) {
      setLocalError(slugError);
      return;
    }

    setLocalError(null);
    onSave({ title: title.trim(), slug: nextSlug });
  }

  function handleDelete(): void {
    if (saving || deleting) {
      return;
    }

    if (confirmSlug.trim() !== project.slug) {
      setLocalError("Type the project slug to confirm deletion");
      return;
    }

    setLocalError(null);
    onDelete(confirmSlug.trim());
  }

  const displayError = localError ?? errorMessage;
  const busy = saving || deleting || exporting;
  const hasChanges =
    title.trim() !== project.title ||
    slug.trim().toLowerCase() !== project.slug;

  return (
    <section className="project-settings-panel" aria-label="Project settings">
      <div className="project-settings-header">
        <div>
          <p className="section-label">Project</p>
          <h2>Project settings</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close project settings"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <form className="project-settings-form" onSubmit={handleSave}>
        <label className="field-label" htmlFor={titleId}>
          Project name
        </label>
        <input
          id={titleId}
          value={title}
          disabled={busy}
          onChange={(event) => {
            const nextTitle = event.target.value;
            setTitle(nextTitle);
            if (!slugTouched) {
              setSlug(slugify(nextTitle));
            }
          }}
        />

        <label className="field-label" htmlFor={slugId}>
          Project slug
        </label>
        <input
          id={slugId}
          value={slug}
          disabled={busy}
          onChange={(event) => {
            setSlugTouched(true);
            setSlug(event.target.value.toLowerCase());
          }}
        />
        <p className="field-help">
          The project slug identifies the project and its storage directory.
          Changing it renames the project folder.
        </p>

        {displayError !== null ? (
          <p className="form-error" role="alert">
            {displayError}
          </p>
        ) : null}

        <div className="dialog-actions">
          <button
            type="submit"
            className="primary-button"
            disabled={busy || !hasChanges}
          >
            {saving ? "Saving..." : "Save changes"}
          </button>
        </div>
      </form>

      <AppearanceSettings
        key={project.slug}
        slug={project.slug}
        projectTitle={project.title}
        initialAppearance={project.appearance}
        onSaved={onAppearanceSaved}
      />

      <section className="project-settings-data" aria-label="Project data">
        <h3>Project data</h3>
        <button
          type="button"
          className="project-export-item"
          disabled={busy}
          onClick={onExportProject}
        >
          <span className="build-export-icon" aria-hidden="true">
            ⧉
          </span>
          <span className="build-export-copy">
            <strong>{exporting ? "Exporting..." : "Export project"}</strong>
            <span>
              Download Markdown files, navigation, settings and assets.
            </span>
          </span>
          <span aria-hidden="true">↓</span>
        </button>
      </section>

      <div className="project-settings-danger">
        <div>
          <h3>Delete project</h3>
          <p>
            Permanently delete all documentation and assets in this project.
          </p>
        </div>
        {!deleteOpen ? (
          <button
            type="button"
            className="danger-outline-button"
            disabled={busy}
            onClick={() => {
              setDeleteOpen(true);
            }}
          >
            Delete project
          </button>
        ) : (
          <div className="project-delete-confirm">
            <label className="project-delete-confirm-label" htmlFor={confirmId}>
              Type{" "}
              <strong className="project-delete-confirm-slug">
                {project.slug}
              </strong>{" "}
              to confirm
            </label>
            <input
              id={confirmId}
              value={confirmSlug}
              disabled={busy}
              onChange={(event) => {
                setConfirmSlug(event.target.value);
              }}
            />
            <div className="dialog-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDeleteOpen(false);
                  setConfirmSlug("");
                  setLocalError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="danger-button"
                disabled={busy}
                onClick={handleDelete}
              >
                {deleting ? "Deleting..." : "Delete project"}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function ProjectSettingsPanel(props: ProjectSettingsPanelProps) {
  return <ProjectSettingsForm key={props.project.slug} {...props} />;
}
