import type { ViewerLink } from "../types";

interface PaginationProps {
  previous: ViewerLink | null;
  next: ViewerLink | null;
  onNavigate: (href: string) => void;
  allowNativeNavigation?: boolean;
}

export function Pagination({
  previous,
  next,
  onNavigate,
  allowNativeNavigation = false,
}: PaginationProps) {
  if (previous === null && next === null) {
    return null;
  }

  return (
    <nav className="viewer-pagination" aria-label="Page">
      {previous === null ? null : (
        <a
          className="viewer-pagination-link previous"
          href={previous.href}
          rel="prev"
          onClick={(event) => {
            if (allowNativeNavigation) {
              return;
            }
            event.preventDefault();
            onNavigate(previous.href);
          }}
        >
          <ArrowLeft />
          <span className="viewer-pagination-copy">
            <span className="viewer-pagination-label">Previous</span>
            <span className="viewer-pagination-title">{previous.title}</span>
          </span>
        </a>
      )}
      {next === null ? null : (
        <a
          className="viewer-pagination-link next"
          href={next.href}
          rel="next"
          onClick={(event) => {
            if (allowNativeNavigation) {
              return;
            }
            event.preventDefault();
            onNavigate(next.href);
          }}
        >
          <span className="viewer-pagination-copy">
            <span className="viewer-pagination-label">Next</span>
            <span className="viewer-pagination-title">{next.title}</span>
          </span>
          <ArrowRight />
        </a>
      )}
    </nav>
  );
}

function ArrowLeft() {
  return (
    <svg
      className="viewer-pagination-arrow"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M11.25 4.5 6.75 9l4.5 4.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ArrowRight() {
  return (
    <svg
      className="viewer-pagination-arrow"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M6.75 4.5 11.25 9l-4.5 4.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
