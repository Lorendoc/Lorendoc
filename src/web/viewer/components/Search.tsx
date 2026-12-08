import type { KeyboardEvent } from "react";

export interface SearchResultItem {
  key: string;
  title: string;
  breadcrumbs: string;
  href: string;
}

interface SearchProps {
  open: boolean;
  query: string;
  results: SearchResultItem[];
  activeIndex: number;
  resolvedTheme: "light" | "dark";
  onQueryChange: (query: string) => void;
  onActiveIndexChange: (index: number) => void;
  onClose: () => void;
  onSelect: (href: string) => void;
}

export function Search({
  open,
  query,
  results,
  activeIndex,
  resolvedTheme,
  onQueryChange,
  onActiveIndexChange,
  onClose,
  onSelect,
}: SearchProps) {
  if (!open) {
    return null;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.length === 0) {
        return;
      }
      onActiveIndexChange((activeIndex + 1) % results.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) {
        return;
      }
      onActiveIndexChange((activeIndex - 1 + results.length) % results.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const selected = results[activeIndex];
      if (selected !== undefined) {
        onSelect(selected.href);
      }
    }
  }

  return (
    <div
      className="viewer-search-overlay"
      data-theme={resolvedTheme}
      role="presentation"
    >
      <button
        type="button"
        className="viewer-search-backdrop"
        aria-label="Close search"
        onClick={onClose}
      />
      <div
        className="viewer-search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Search documentation"
      >
        <input
          className="viewer-search-input"
          type="search"
          value={query}
          placeholder="Search pages and headings..."
          aria-autocomplete="list"
          aria-controls="viewer-search-results"
          autoFocus
          onChange={(event) => {
            onQueryChange(event.target.value);
          }}
          onKeyDown={handleKeyDown}
        />
        <ul
          id="viewer-search-results"
          className="viewer-search-results"
          role="listbox"
        >
          {query.trim().length === 0 ? (
            <li className="viewer-search-empty">Type to search this project</li>
          ) : results.length === 0 ? (
            <li className="viewer-search-empty">No results</li>
          ) : (
            results.map((result, index) => (
              <li
                key={result.key}
                role="option"
                aria-selected={index === activeIndex}
              >
                <button
                  type="button"
                  className={`viewer-search-result${index === activeIndex ? " is-active" : ""}`}
                  onMouseEnter={() => {
                    onActiveIndexChange(index);
                  }}
                  onClick={() => {
                    onSelect(result.href);
                  }}
                >
                  <span className="viewer-search-result-title">
                    {result.title}
                  </span>
                  <span className="viewer-search-result-path">
                    {result.breadcrumbs}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
