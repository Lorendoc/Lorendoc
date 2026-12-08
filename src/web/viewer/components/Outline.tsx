import type { Heading } from "../types";

interface OutlineProps {
  headings: Heading[];
  activeId: string | null;
  onNavigate: (headingId: string) => void;
}

export function Outline({ headings, activeId, onNavigate }: OutlineProps) {
  const items = headings.filter(
    (heading) => heading.level >= 2 && heading.level <= 4,
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <aside className="viewer-outline" aria-label="On this page">
      <p className="viewer-panel-label">On this page</p>
      <ul className="viewer-outline-list" role="list">
        {items.map((heading) => {
          const isActive = heading.id === activeId;
          return (
            <li
              key={`${heading.id}-${String(heading.level)}`}
              className={`viewer-outline-item level-${String(heading.level)}${isActive ? " is-active" : ""}`}
            >
              <a
                href={`#${encodeURIComponent(heading.id)}`}
                aria-current={isActive ? "location" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  onNavigate(heading.id);
                }}
              >
                {heading.title.length === 0 ? "Section" : heading.title}
              </a>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
