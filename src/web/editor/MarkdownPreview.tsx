import rehypeSanitize from "rehype-sanitize";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { assetFileUrl } from "../client/api";
import type { Page } from "../types";

interface MarkdownPreviewProps {
  content: string;
  projectSlug: string | null;
  pages: Page[];
  onPageLink?: (pageId: string) => void;
}

function flattenPages(pages: Page[]): Page[] {
  return pages.flatMap((page) => [
    page,
    ...(page.children === undefined ? [] : flattenPages(page.children)),
  ]);
}

function findPageByFile(pages: Page[], fileName: string): Page | undefined {
  return flattenPages(pages).find((page) => page.file === fileName);
}

function resolveHref(
  href: string | undefined,
  projectSlug: string | null,
): string | undefined {
  if (href === undefined) {
    return undefined;
  }

  if (projectSlug === null) {
    return href;
  }

  const pathPart = href.split("#")[0] ?? href;
  if (
    pathPart.includes("assets/images/") ||
    pathPart.startsWith("../assets/images/")
  ) {
    const fileName = pathPart.split("/").at(-1);
    if (fileName !== undefined && fileName.length > 0) {
      return assetFileUrl(projectSlug, fileName);
    }
  }

  return href;
}

export function MarkdownPreview({
  content,
  projectSlug,
  pages,
  onPageLink,
}: MarkdownPreviewProps) {
  return (
    <div className="markdown-preview">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        urlTransform={(url) => resolveHref(url, projectSlug) ?? url}
        components={{
          a({ href, children }) {
            const pathPart = (href ?? "").split("#")[0] ?? "";
            const fileName = pathPart.split("/").at(-1);
            if (
              fileName !== undefined &&
              fileName.endsWith(".md") &&
              !pathPart.startsWith("http")
            ) {
              const page = findPageByFile(pages, fileName);
              if (page !== undefined) {
                return (
                  <a
                    href={href}
                    onClick={(event) => {
                      event.preventDefault();
                      onPageLink?.(page.id);
                    }}
                  >
                    {children}
                  </a>
                );
              }
            }

            return <a href={href}>{children}</a>;
          },
          img({ src, alt }) {
            return <img src={src} alt={alt ?? ""} />;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
