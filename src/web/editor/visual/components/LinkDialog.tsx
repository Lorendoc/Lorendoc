import { useEffect, useMemo, useState } from "react";

import type { Page } from "../../../types";

export type LinkDialogType =
  | "external"
  | "page"
  | "page-heading"
  | "current-heading"
  | "asset";

export interface LinkDialogHeading {
  id: string;
  title: string;
}

export interface LinkDialogAsset {
  name: string;
}

export interface LinkDialogResult {
  text: string;
  href: string;
}

interface LinkDialogProps {
  open: boolean;
  initialText: string;
  initialHref: string;
  pages: Page[];
  currentPageId: string | null;
  currentHeadings: LinkDialogHeading[];
  loadPageHeadings: (pageId: string) => Promise<LinkDialogHeading[]>;
  assets: LinkDialogAsset[];
  onCancel: () => void;
  onSubmit: (result: LinkDialogResult) => void;
}

function flattenPages(
  items: Page[],
  trail: string[] = [],
): Array<{ page: Page; label: string }> {
  const rows: Array<{ page: Page; label: string }> = [];
  for (const page of items) {
    const label = [...trail, page.title].join(" / ");
    rows.push({ page, label });
    if (page.children !== undefined && page.children.length > 0) {
      rows.push(...flattenPages(page.children, [...trail, page.title]));
    }
  }
  return rows;
}

function isSafeExternalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function detectInitialType(
  initialHref: string,
  pageOptions: Array<{ page: Page; label: string }>,
): {
  linkType: LinkDialogType;
  externalUrl: string;
  pageId: string;
  headingId: string;
  assetName: string;
} {
  if (initialHref.startsWith("http://") || initialHref.startsWith("https://")) {
    return {
      linkType: "external",
      externalUrl: initialHref,
      pageId: pageOptions[0]?.page.id ?? "",
      headingId: "",
      assetName: "",
    };
  }
  if (initialHref.startsWith("#")) {
    return {
      linkType: "current-heading",
      externalUrl: "https://",
      pageId: pageOptions[0]?.page.id ?? "",
      headingId: initialHref.slice(1),
      assetName: "",
    };
  }
  if (initialHref.includes("assets/images/")) {
    return {
      linkType: "asset",
      externalUrl: "https://",
      pageId: pageOptions[0]?.page.id ?? "",
      headingId: "",
      assetName: initialHref.split("/").pop() ?? "",
    };
  }

  const [filePart, fragment = ""] = initialHref.split("#");
  const match = pageOptions.find((row) => row.page.file === filePart);
  return {
    linkType: fragment.length > 0 ? "page-heading" : "page",
    externalUrl: "https://",
    pageId: match?.page.id ?? pageOptions[0]?.page.id ?? "",
    headingId: fragment,
    assetName: "",
  };
}

function LinkDialogForm({
  initialText,
  initialHref,
  pages,
  currentHeadings,
  loadPageHeadings,
  assets,
  onCancel,
  onSubmit,
}: Omit<LinkDialogProps, "open" | "currentPageId">) {
  const pageOptions = useMemo(() => flattenPages(pages), [pages]);
  const initial = useMemo(
    () => detectInitialType(initialHref, pageOptions),
    [initialHref, pageOptions],
  );

  const [text, setText] = useState(initialText);
  const [linkType, setLinkType] = useState<LinkDialogType>(initial.linkType);
  const [externalUrl, setExternalUrl] = useState(initial.externalUrl);
  const [pageId, setPageId] = useState(initial.pageId);
  const [headingId, setHeadingId] = useState(initial.headingId);
  const [assetName, setAssetName] = useState(initial.assetName);
  const needsPageHeadings =
    (linkType === "page-heading" || linkType === "page") && pageId.length > 0;
  const [pageHeadings, setPageHeadings] = useState<LinkDialogHeading[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadingHeadings, setLoadingHeadings] = useState(needsPageHeadings);

  useEffect(() => {
    if (!needsPageHeadings) {
      return undefined;
    }
    let cancelled = false;
    void loadPageHeadings(pageId)
      .then((headings) => {
        if (!cancelled) {
          setPageHeadings(headings);
          setLoadingHeadings(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPageHeadings([]);
          setLoadingHeadings(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [needsPageHeadings, pageId, loadPageHeadings]);

  function buildHref(): string | null {
    if (linkType === "external") {
      const trimmed = externalUrl.trim();
      if (!isSafeExternalUrl(trimmed)) {
        setError("Enter a valid http(s) URL.");
        return null;
      }
      return trimmed;
    }

    if (linkType === "current-heading") {
      if (headingId.trim().length === 0) {
        setError("Select a heading.");
        return null;
      }
      return `#${headingId.trim()}`;
    }

    if (linkType === "asset") {
      if (assetName.trim().length === 0) {
        setError("Select an asset.");
        return null;
      }
      return `../assets/images/${assetName.trim()}`;
    }

    const selected = pageOptions.find((row) => row.page.id === pageId);
    if (selected === undefined) {
      setError("Select a page.");
      return null;
    }
    if (linkType === "page") {
      return selected.page.file;
    }
    if (headingId.trim().length === 0) {
      setError("Select a heading.");
      return null;
    }
    return `${selected.page.file}#${headingId.trim()}`;
  }

  const headingOptions =
    linkType === "current-heading" ? currentHeadings : pageHeadings;

  return (
    <div className="dialog-backdrop" role="presentation">
      <section
        className="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="visual-link-dialog-title"
      >
        <h2 id="visual-link-dialog-title">Insert link</h2>
        <label className="field-label">
          Text
          <input
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
            aria-label="Link text"
          />
        </label>
        <label className="field-label">
          Link type
          <select
            value={linkType}
            onChange={(event) => {
              setLinkType(event.target.value as LinkDialogType);
            }}
            aria-label="Link type"
          >
            <option value="external">External URL</option>
            <option value="page">Project page</option>
            <option value="page-heading">Heading in another page</option>
            <option value="current-heading">Heading in current document</option>
            <option value="asset">Project asset</option>
          </select>
        </label>

        {linkType === "external" ? (
          <label className="field-label">
            URL
            <input
              value={externalUrl}
              onChange={(event) => {
                setExternalUrl(event.target.value);
              }}
              aria-label="External URL"
            />
          </label>
        ) : null}

        {linkType === "page" || linkType === "page-heading" ? (
          <label className="field-label">
            Page
            <select
              value={pageId}
              onChange={(event) => {
                setPageId(event.target.value);
              }}
              aria-label="Project page"
            >
              {pageOptions.map((row) => (
                <option key={row.page.id} value={row.page.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {linkType === "page-heading" || linkType === "current-heading" ? (
          <label className="field-label">
            Heading
            <select
              value={headingId}
              onChange={(event) => {
                setHeadingId(event.target.value);
              }}
              aria-label="Heading"
              disabled={loadingHeadings}
            >
              <option value="">Select heading</option>
              {headingOptions.map((heading) => (
                <option key={heading.id} value={heading.id}>
                  {heading.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {linkType === "asset" ? (
          <label className="field-label">
            Asset
            <select
              value={assetName}
              onChange={(event) => {
                setAssetName(event.target.value);
              }}
              aria-label="Project asset"
            >
              <option value="">Select asset</option>
              {assets.map((asset) => (
                <option key={asset.name} value={asset.name}>
                  {asset.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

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
              const href = buildHref();
              if (href === null) {
                return;
              }
              const label = text.trim().length > 0 ? text.trim() : href;
              onSubmit({ text: label, href });
            }}
          >
            Insert link
          </button>
        </div>
      </section>
    </div>
  );
}

export function LinkDialog({
  open,
  initialText,
  initialHref,
  pages,
  currentHeadings,
  loadPageHeadings,
  assets,
  onCancel,
  onSubmit,
}: LinkDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <LinkDialogForm
      key={`${initialText}:${initialHref}`}
      initialText={initialText}
      initialHref={initialHref}
      pages={pages}
      currentHeadings={currentHeadings}
      loadPageHeadings={loadPageHeadings}
      assets={assets}
      onCancel={onCancel}
      onSubmit={onSubmit}
    />
  );
}
