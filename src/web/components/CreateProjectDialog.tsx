/* eslint-disable @typescript-eslint/unbound-method */
import { useId, useState } from "react";

import { validateProjectSlug, validateProjectTitle } from "../projectSlug";
import { slugify } from "../slugify";

interface CreateProjectDialogProps {
  open: boolean;
  submitting: boolean;
  errorMessage: string | null;
  onClose(): void;
  onSubmit(input: { title: string; slug: string }): void;
}

interface CreateProjectFormProps {
  submitting: boolean;
  errorMessage: string | null;
  onClose(): void;
  onSubmit(input: { title: string; slug: string }): void;
}

function CreateProjectForm({
  submitting,
  errorMessage,
  onClose,
  onSubmit,
}: CreateProjectFormProps) {
  const titleId = useId();
  const slugId = useId();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  function handleSubmit(event: { preventDefault(): void }): void {
    event.preventDefault();
    if (submitting) {
      return;
    }

    const titleError = validateProjectTitle(title);
    if (titleError !== null) {
      setLocalError(titleError);
      return;
    }

    const nextSlug = slug.trim().toLowerCase() || slugify(title);
    const slugError = validateProjectSlug(nextSlug);
    if (slugError !== null) {
      setLocalError(slugError);
      return;
    }

    setLocalError(null);
    onSubmit({ title: title.trim(), slug: nextSlug });
  }

  const displayError = localError ?? errorMessage;

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <section
        className="dialog-card create-project-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-project-title"
      >
        <h2 id="create-project-title">Create project</h2>
        <form className="create-project-form" onSubmit={handleSubmit}>
          <label className="field-label" htmlFor={titleId}>
            Project name
          </label>
          <input
            id={titleId}
            value={title}
            autoFocus
            disabled={submitting}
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
            disabled={submitting}
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(event.target.value.toLowerCase());
            }}
          />
          {displayError !== null ? (
            <p className="form-error" role="alert">
              {displayError}
            </p>
          ) : null}
          <div className="dialog-actions">
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                if (!submitting) {
                  onClose();
                }
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-button"
              disabled={submitting}
            >
              {submitting ? "Creating..." : "Create project"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function CreateProjectDialog({
  open,
  submitting,
  errorMessage,
  onClose,
  onSubmit,
}: CreateProjectDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <CreateProjectForm
      key="create-project-form"
      submitting={submitting}
      errorMessage={errorMessage}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  );
}
