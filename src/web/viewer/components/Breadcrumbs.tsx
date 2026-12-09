import type { ViewerLink } from "../types";

interface BreadcrumbsProps {
  items: ViewerLink[];
  onNavigate: (href: string) => void;
  allowNativeNavigation?: boolean;
}

export function Breadcrumbs({
  items,
  onNavigate,
  allowNativeNavigation = false,
}: BreadcrumbsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <nav className="viewer-breadcrumbs" aria-label="Breadcrumb">
      <ol>
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <li key={`${item.href}-${item.title}`}>
              {isLast ? (
                <span aria-current="page">{item.title}</span>
              ) : (
                <a
                  href={item.href}
                  onClick={(event) => {
                    if (allowNativeNavigation) {
                      return;
                    }
                    event.preventDefault();
                    onNavigate(item.href);
                  }}
                >
                  {item.title}
                </a>
              )}
              {isLast ? null : (
                <span className="viewer-breadcrumb-sep" aria-hidden="true">
                  /
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
