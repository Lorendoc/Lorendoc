import type { KeyboardEvent } from "react";

import type { ViewerNavigationItem } from "../types";

interface NavigationProps {
  items: ViewerNavigationItem[];
  activePageId: string | null;
  expandedIds: Set<string>;
  onToggle: (pageId: string) => void;
  onNavigate: (href: string) => void;
  /** When true, click handlers do not call preventDefault so plain links work. */
  allowNativeNavigation?: boolean;
}

export function Navigation({
  items,
  activePageId,
  expandedIds,
  onToggle,
  onNavigate,
  allowNativeNavigation = false,
}: NavigationProps) {
  return (
    <nav
      id="viewer-navigation"
      className="viewer-nav"
      aria-label="Documentation"
    >
      <div className="viewer-nav-scroll">
        {items.length === 0 ? (
          <p className="viewer-empty-copy">No pages yet.</p>
        ) : (
          <ul className="viewer-nav-list" role="list">
            {items.map((item) => (
              <NavigationNode
                key={item.id}
                item={item}
                depth={1}
                activePageId={activePageId}
                expandedIds={expandedIds}
                onToggle={onToggle}
                onNavigate={onNavigate}
                allowNativeNavigation={allowNativeNavigation}
              />
            ))}
          </ul>
        )}
      </div>
      <p className="viewer-nav-footer">Powered by Lorendoc</p>
    </nav>
  );
}

interface NavigationNodeProps {
  item: ViewerNavigationItem;
  depth: number;
  activePageId: string | null;
  expandedIds: Set<string>;
  onToggle: (pageId: string) => void;
  onNavigate: (href: string) => void;
  allowNativeNavigation: boolean;
}

function NavigationNode({
  item,
  depth,
  activePageId,
  expandedIds,
  onToggle,
  onNavigate,
  allowNativeNavigation,
}: NavigationNodeProps) {
  const hasChildren = item.children !== undefined && item.children.length > 0;
  const expanded = hasChildren && expandedIds.has(item.id);
  const isActive = item.id === activePageId;

  function handleKeyDown(event: KeyboardEvent<HTMLAnchorElement>): void {
    if (!hasChildren) {
      return;
    }
    if (event.key === "ArrowRight" && !expanded) {
      event.preventDefault();
      onToggle(item.id);
    }
    if (event.key === "ArrowLeft" && expanded) {
      event.preventDefault();
      onToggle(item.id);
    }
  }

  return (
    <li
      className="viewer-nav-item"
      style={{ ["--nav-depth" as string]: depth }}
    >
      <div className={`viewer-nav-row${isActive ? " is-active" : ""}`}>
        {hasChildren ? (
          <button
            type="button"
            className="viewer-nav-expand"
            aria-label={
              expanded ? `Collapse ${item.title}` : `Expand ${item.title}`
            }
            aria-expanded={expanded}
            onClick={() => {
              onToggle(item.id);
            }}
          >
            <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
          </button>
        ) : (
          <span className="viewer-nav-expand-spacer" aria-hidden="true" />
        )}
        <a
          href={item.href}
          className="viewer-nav-link"
          aria-current={isActive ? "page" : undefined}
          onClick={(event) => {
            if (allowNativeNavigation) {
              return;
            }
            event.preventDefault();
            onNavigate(item.href);
          }}
          onKeyDown={handleKeyDown}
        >
          {item.title}
        </a>
      </div>
      {hasChildren ? (
        <ul
          className="viewer-nav-list"
          role="list"
          hidden={!expanded}
          data-nav-children={item.id}
        >
          {item.children?.map((child) => (
            <NavigationNode
              key={child.id}
              item={child}
              depth={depth + 1}
              activePageId={activePageId}
              expandedIds={expandedIds}
              onToggle={onToggle}
              onNavigate={onNavigate}
              allowNativeNavigation={allowNativeNavigation}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
