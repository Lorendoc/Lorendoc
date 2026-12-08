import type { Heading, ViewerArticle } from "../types";
import { Breadcrumbs } from "./Breadcrumbs";
import { Pagination } from "./Pagination";
import type { ViewerLink } from "../types";

interface ArticleProps {
  title: string;
  article: ViewerArticle;
  breadcrumbs: ViewerLink[];
  previous: ViewerLink | null;
  next: ViewerLink | null;
  onNavigate: (href: string) => void;
  contentRef?: { current: HTMLElement | null };
}

export function Article({
  title,
  article,
  breadcrumbs,
  previous,
  next,
  onNavigate,
  contentRef,
}: ArticleProps) {
  const showFallbackTitle = !hasH1(article.headings);

  return (
    <div className="viewer-article-column">
      <Breadcrumbs items={breadcrumbs} onNavigate={onNavigate} />
      <article
        id="viewer-article"
        className="viewer-article"
        ref={(node) => {
          if (contentRef !== undefined) {
            contentRef.current = node;
          }
        }}
      >
        {showFallbackTitle ? (
          <h1 className="viewer-fallback-title">{title}</h1>
        ) : null}
        <div
          className="viewer-article-body"
          dangerouslySetInnerHTML={{ __html: article.html }}
        />
      </article>
      <Pagination previous={previous} next={next} onNavigate={onNavigate} />
    </div>
  );
}

function hasH1(headings: Heading[]): boolean {
  return headings.some((heading) => heading.level === 1);
}
