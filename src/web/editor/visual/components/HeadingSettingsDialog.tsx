import { useState } from "react";

import { isValidAnchorId } from "../anchors";

interface HeadingSettingsDialogProps {
  open: boolean;
  level: number;
  customAnchor: string;
  onCancel: () => void;
  onApply: (result: { level: number; customAnchor: string | null }) => void;
}

function HeadingSettingsForm({
  level,
  customAnchor,
  onCancel,
  onApply,
}: Omit<HeadingSettingsDialogProps, "open">) {
  const [nextLevel, setNextLevel] = useState(level);
  const [anchor, setAnchor] = useState(customAnchor);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="dialog-backdrop" role="presentation">
      <section
        className="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="heading-settings-title"
      >
        <h2 id="heading-settings-title">Heading settings</h2>
        <label className="field-label">
          Level
          <select
            value={String(nextLevel)}
            onChange={(event) => {
              setNextLevel(Number(event.target.value));
            }}
            aria-label="Heading level"
          >
            {[1, 2, 3, 4, 5, 6].map((value) => (
              <option key={value} value={value}>
                Heading {value}
              </option>
            ))}
          </select>
        </label>
        <label className="field-label">
          Custom anchor
          <input
            value={anchor}
            onChange={(event) => {
              setAnchor(event.target.value);
            }}
            placeholder="optional-id"
            aria-label="Custom anchor"
          />
        </label>
        {error !== null ? (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              const trimmed = anchor.trim();
              if (trimmed.length > 0 && !isValidAnchorId(trimmed)) {
                setError(
                  "Anchor must start with a letter and use letters, numbers, _, -, or :.",
                );
                return;
              }
              onApply({
                level: nextLevel,
                customAnchor: trimmed.length === 0 ? null : trimmed,
              });
            }}
          >
            Apply
          </button>
        </div>
      </section>
    </div>
  );
}

export function HeadingSettingsDialog({
  open,
  level,
  customAnchor,
  onCancel,
  onApply,
}: HeadingSettingsDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <HeadingSettingsForm
      key={`${String(level)}:${customAnchor}`}
      level={level}
      customAnchor={customAnchor}
      onCancel={onCancel}
      onApply={onApply}
    />
  );
}
