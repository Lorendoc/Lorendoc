import { useState } from "react";
import type { Appearance } from "../../service/projects/appearance";
import { assetFileUrl, saveAppearance, uploadAsset } from "../client/api";
import type { ProjectRecord } from "../types";

const textFields = [
  ["title", "Site title", 120],
  ["description", "Site description", 500],
  ["baseUrl", "Public base URL", 2048],
  ["footer", "Footer text", 500],
] as const;

export function AppearanceSettings({
  slug,
  projectTitle,
  initialAppearance,
  onSaved,
}: {
  slug: string;
  projectTitle: string;
  initialAppearance: Appearance | undefined;
  onSaved: (project: ProjectRecord) => void;
}) {
  const [draft, setDraft] = useState<Appearance>(initialAppearance ?? {});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function set<K extends keyof Appearance>(key: K, value: Appearance[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const updated = await saveAppearance(slug, draft);
      setDraft(updated.appearance ?? {});
      onSaved(updated);
      setMessage("Appearance saved.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save appearance",
      );
    } finally {
      setBusy(false);
    }
  }

  async function upload(field: "logo" | "favicon", file: File) {
    setBusy(true);
    setMessage("");
    try {
      const { asset } = await uploadAsset(slug, file);
      set(field, asset.id);
      setMessage(
        `${field === "logo" ? "Logo" : "Favicon"} uploaded. Save appearance to apply.`,
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not upload image",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="project-settings-form site-settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3>Site appearance</h3>
      <fieldset disabled={busy} className="site-settings-fields">
        {textFields.map(([key, label, maxLength]) => (
          <label key={key}>
            {label}
            <input
              maxLength={maxLength}
              type={key === "baseUrl" ? "url" : "text"}
              value={draft[key] ?? ""}
              onChange={(event) => {
                set(key, event.target.value || undefined);
              }}
            />
          </label>
        ))}
        <label>
          Default theme
          <select
            value={draft.theme ?? "system"}
            onChange={(event) => {
              const value = event.target.value;
              set(
                "theme",
                value === "light" || value === "dark" ? value : "system",
              );
            }}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <div className="site-settings-row">
          <label>
            Accent color
            <input
              type="color"
              value={draft.accent ?? "#7c6cff"}
              onChange={(event) => {
                set("accent", event.target.value);
              }}
            />
          </label>
          <button
            type="button"
            className="ghost-button"
            onClick={() => {
              set("accent", undefined);
            }}
          >
            Use default accent
          </button>
        </div>
        <label>
          Article width
          <select
            value={draft.width ?? "standard"}
            onChange={(event) => {
              set("width", event.target.value === "wide" ? "wide" : "standard");
            }}
          >
            <option value="standard">Standard</option>
            <option value="wide">Wide</option>
          </select>
        </label>
        <label className="site-settings-checkbox">
          <input
            type="checkbox"
            checked={draft.navigation !== false}
            onChange={(event) => {
              set("navigation", event.target.checked);
            }}
          />{" "}
          Show navigation
        </label>
        <label className="site-settings-checkbox">
          <input
            type="checkbox"
            checked={draft.outline !== false}
            onChange={(event) => {
              set("outline", event.target.checked);
            }}
          />{" "}
          Show outline
        </label>
        {(["logo", "favicon"] as const).map((field) => (
          <div key={field} className="site-settings-image">
            <label>
              {field === "logo" ? "Logo" : "Favicon"}
              <input
                type="file"
                accept={
                  field === "favicon"
                    ? "image/png,image/jpeg,image/webp,image/gif,.ico"
                    : "image/png,image/jpeg,image/webp,image/gif"
                }
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void upload(field, file);
                }}
              />
            </label>
            {draft[field] ? (
              <div className="site-settings-image-current">
                <img src={assetFileUrl(slug, draft[field])} alt="" />
                <span>{draft[field]}</span>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => {
                    set(field, undefined);
                  }}
                >
                  Remove {field}
                </button>
              </div>
            ) : (
              <p className="placeholder-copy">No {field} selected</p>
            )}
          </div>
        ))}
        {(["headerLinks", "footerLinks"] as const).map((field) => {
          const links = draft[field] ?? [];
          return (
            <fieldset key={field} className="site-settings-links">
              <legend>
                {field === "headerLinks" ? "Header links" : "Footer links"}
              </legend>
              {links.map((link, index) => (
                <div key={index} className="site-settings-link">
                  <label>
                    Label{" "}
                    <input
                      required
                      maxLength={120}
                      value={link.label}
                      onChange={(event) => {
                        set(
                          field,
                          links.map((item, position) =>
                            position === index
                              ? { ...item, label: event.target.value }
                              : item,
                          ),
                        );
                      }}
                    />
                  </label>
                  <label>
                    URL{" "}
                    <input
                      required
                      type="url"
                      maxLength={2048}
                      value={link.url}
                      onChange={(event) => {
                        set(
                          field,
                          links.map((item, position) =>
                            position === index
                              ? { ...item, url: event.target.value }
                              : item,
                          ),
                        );
                      }}
                    />
                  </label>
                  <div className="site-settings-actions">
                    <button
                      type="button"
                      className="ghost-button"
                      disabled={index === 0}
                      onClick={() => {
                        const reordered = [...links];
                        reordered.splice(
                          index - 1,
                          2,
                          ...links.slice(index - 1, index + 1).reverse(),
                        );
                        set(field, reordered);
                      }}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        set(
                          field,
                          links.filter((_, position) => position !== index),
                        );
                      }}
                    >
                      Remove link
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="ghost-button"
                disabled={links.length >= 10}
                onClick={() => {
                  set(field, [...links, { label: "", url: "" }]);
                }}
              >
                Add link
              </button>
            </fieldset>
          );
        })}
        <section
          aria-label="Brand preview"
          className="site-brand-preview"
          data-theme={draft.theme}
        >
          {draft.logo ? (
            <img
              alt=""
              src={`/api/v1/projects/${encodeURIComponent(slug)}/assets/${encodeURIComponent(draft.logo)}/file`}
            />
          ) : null}
          <strong
            style={{ borderBottom: `3px solid ${draft.accent ?? "#7c6cff"}` }}
          >
            {draft.title || projectTitle}
          </strong>
          {draft.description ? <p>{draft.description}</p> : null}
        </section>
        <div className="site-settings-actions">
          <button type="submit" className="primary-button">
            Save appearance
          </button>
          <button
            type="button"
            className="ghost-button"
            onClick={() => {
              setDraft({});
              setMessage("Defaults selected. Save to apply.");
            }}
          >
            Restore defaults
          </button>
        </div>
      </fieldset>
      <p className="site-settings-status" role="status">
        {message}
      </p>
    </form>
  );
}
