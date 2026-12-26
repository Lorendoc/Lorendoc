import { useEffect, useRef, useState, type MouseEvent } from "react";

import { ApiError, compilePreview } from "../client/api";
import {
  initializeExtensions,
  revealContainers,
} from "../content/extensions/initialize";
import type { PreviewDiagnostic, PreviewDocument } from "../types";

const PREVIEW_DEBOUNCE_MS = 350;

interface MarkdownPreviewProps {
  content: string;
  projectSlug: string | null;
  pageId: string | null;
  visible: boolean;
  onPageLink?: (pageId: string, fragment?: string) => void;
}

export function MarkdownPreview({
  content,
  projectSlug,
  pageId,
  visible,
  onPageLink,
}: MarkdownPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const lastSuccessRef = useRef<{
    projectSlug: string;
    pageId: string;
    document: PreviewDocument;
  } | null>(null);

  const [html, setHtml] = useState("");
  const [diagnostics, setDiagnostics] = useState<PreviewDiagnostic[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (visible && containerRef.current)
      return initializeExtensions(containerRef.current);
  }, [visible, html]);

  useEffect(() => {
    if (!visible || projectSlug === null || pageId === null) {
      abortRef.current?.abort();
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setStatus((current) => (current === "ready" ? current : "loading"));
      setErrorMessage(null);

      void compilePreview(
        projectSlug,
        { pageId, source: content },
        { signal: controller.signal },
      )
        .then((document) => {
          if (requestIdRef.current !== requestId) {
            return;
          }

          lastSuccessRef.current = {
            projectSlug,
            pageId,
            document,
          };
          setHtml(document.html);
          setDiagnostics(document.diagnostics);
          setStatus("ready");
          setStale(false);
          setErrorMessage(null);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || requestIdRef.current !== requestId) {
            return;
          }

          const cached = lastSuccessRef.current;
          const canReuse =
            cached !== null &&
            cached.projectSlug === projectSlug &&
            cached.pageId === pageId;

          if (canReuse) {
            setHtml(cached.document.html);
            setDiagnostics(cached.document.diagnostics);
            setStale(true);
          } else {
            setHtml("");
            setDiagnostics([]);
            setStale(false);
          }

          setStatus("error");
          setErrorMessage(
            error instanceof ApiError
              ? error.message
              : "Markdown preview failed",
          );
        });
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [content, pageId, projectSlug, visible]);

  function handleClick(event: MouseEvent<HTMLDivElement>): void {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const anchor = target.closest("a");
    if (!(anchor instanceof HTMLAnchorElement)) {
      return;
    }

    const pageTarget = anchor.dataset.pageId;
    if (pageTarget !== undefined && pageTarget.length > 0) {
      event.preventDefault();
      const fragment = anchor.hash.startsWith("#")
        ? anchor.hash.slice(1)
        : undefined;
      onPageLink?.(pageTarget, fragment);
      return;
    }

    const href = anchor.getAttribute("href");
    if (href !== null && href.startsWith("#") && href.length > 1) {
      event.preventDefault();
      scrollToAnchor(href.slice(1));
    }
  }

  function scrollToAnchor(fragment: string): void {
    const root = containerRef.current;
    if (root === null) {
      return;
    }
    const decoded = decodeURIComponent(fragment);
    const element =
      root.querySelector(`#${cssEscape(decoded)}`) ??
      root.querySelector(`[id="${CSS.escape(decoded)}"]`);
    if (element instanceof HTMLElement) {
      revealContainers(element);
      element.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }

  const warningCount = diagnostics.filter(
    (item) => item.severity === "warning",
  ).length;

  return (
    <div className="markdown-preview-shell">
      <div className="preview-meta">
        {status === "loading" ? <span>Compiling…</span> : null}
        {status === "error" ? (
          <span className="preview-error">
            {stale ? "Showing last successful preview. " : null}
            {errorMessage}
          </span>
        ) : null}
        {status === "ready" && warningCount > 0 ? (
          <span className="preview-warnings">
            {String(warningCount)} warning{warningCount === 1 ? "" : "s"}
          </span>
        ) : null}
        {stale && status !== "error" ? (
          <span className="preview-stale">Stale preview</span>
        ) : null}
      </div>
      <div
        ref={containerRef}
        className="markdown-preview"
        onClick={handleClick}
        // HTML is produced by the trusted server Markdown Engine pipeline.
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replaceAll(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/gu, "\\$1");
}
