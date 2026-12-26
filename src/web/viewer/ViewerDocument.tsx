import { Article } from "./components/Article";
import { Header } from "./components/Header";
import type { CSSProperties } from "react";
import { Navigation } from "./components/Navigation";
import { Outline } from "./components/Outline";
import type {
  ViewerLink,
  ViewerNavigationItem,
  ViewerPage,
  ViewerProject,
  ViewerThemePreference,
  Heading,
} from "./types";

export interface ViewerDocumentProps {
  project: ViewerProject;
  navigation: ViewerNavigationItem[];
  page: ViewerPage | null;
  articleHtml: string;
  headings: Heading[];
  breadcrumbs: ViewerLink[];
  previous: ViewerLink | null;
  next: ViewerLink | null;
  theme: ViewerThemePreference;
  resolvedTheme: "light" | "dark";
  expandedIds: Set<string>;
  activeHeadingId: string | null;
  navOpen: boolean;
  outlineOpen: boolean;
  statusMessage?: string | null;
  articleRef?: { current: HTMLElement | null };
  mainScrollRef?: { current: HTMLElement | null };
  onThemeChange: (theme: ViewerThemePreference) => void;
  onOpenSearch: () => void;
  onToggleNav: () => void;
  onToggleOutline: () => void;
  onToggleExpanded: (pageId: string) => void;
  onNavigate: (href: string) => void;
  onOutlineNavigate: (headingId: string) => void;
  allowNativeNavigation?: boolean;
  includeSearchShell?: boolean;
  pageDepth?: number;
}

export function ViewerDocument({
  project,
  navigation,
  page,
  articleHtml,
  headings,
  breadcrumbs,
  previous,
  next,
  theme,
  resolvedTheme,
  expandedIds,
  activeHeadingId,
  navOpen,
  outlineOpen,
  statusMessage = null,
  articleRef,
  mainScrollRef,
  onThemeChange,
  onOpenSearch,
  onToggleNav,
  onToggleOutline,
  onToggleExpanded,
  onNavigate,
  onOutlineNavigate,
  allowNativeNavigation = false,
  includeSearchShell = false,
  pageDepth = 0,
}: ViewerDocumentProps) {
  const outlineHeadings = headings.filter(
    (heading) => heading.level >= 2 && heading.level <= 4,
  );
  const appearance = project.appearance;
  const hasOutline =
    appearance?.outline !== false && outlineHeadings.length > 0;
  const style = appearance?.accent
    ? ({ "--site-accent": appearance.accent } as CSSProperties)
    : undefined;

  return (
    <div
      className={`viewer${navOpen ? " nav-open" : ""}${outlineOpen ? " outline-open" : ""}${hasOutline ? " has-outline" : ""}`}
      data-theme={
        allowNativeNavigation &&
        appearance?.theme !== "light" &&
        appearance?.theme !== "dark"
          ? "system"
          : resolvedTheme
      }
      data-default-theme={appearance?.theme ?? "system"}
      data-width={appearance?.width}
      data-hide-navigation={appearance?.navigation === false || undefined}
      style={style}
      data-page-depth={String(pageDepth)}
    >
      <a className="viewer-skip-link" href="#viewer-article">
        Skip to content
      </a>

      <aside className="viewer-nav-pane">
        <div className="viewer-nav-brand">
          {project.logoHref ? (
            <img className="viewer-site-logo" src={project.logoHref} alt="" />
          ) : (
            <span className="viewer-logo" aria-hidden="true">
              L
            </span>
          )}
          <span className="viewer-project-title">{project.title}</span>
        </div>
        <Navigation
          items={navigation}
          activePageId={page?.id ?? null}
          expandedIds={expandedIds}
          onToggle={onToggleExpanded}
          onNavigate={onNavigate}
          allowNativeNavigation={allowNativeNavigation}
        />
      </aside>

      <div className="viewer-stage">
        <Header
          brand={appearance?.navigation === false ? project : undefined}
          links={appearance?.headerLinks}
          theme={theme}
          resolvedTheme={resolvedTheme}
          onThemeChange={onThemeChange}
          onOpenSearch={onOpenSearch}
          onToggleNav={onToggleNav}
          navOpen={navOpen}
        />
        <div className="viewer-stage-body">
          <main
            className="viewer-main"
            ref={(node) => {
              if (mainScrollRef !== undefined) {
                mainScrollRef.current = node;
              }
            }}
          >
            {statusMessage !== null ? (
              <p className="viewer-status" role="status">
                {statusMessage}
              </p>
            ) : null}
            {page === null ? (
              <div className="viewer-empty-state">
                <h1>{project.title}</h1>
                <p>This project has no documentation pages yet.</p>
              </div>
            ) : (
              <Article
                title={page.title}
                article={{ html: articleHtml, headings }}
                breadcrumbs={breadcrumbs}
                previous={previous}
                next={next}
                onNavigate={onNavigate}
                allowNativeNavigation={allowNativeNavigation}
                {...(articleRef === undefined
                  ? {}
                  : { contentRef: articleRef })}
              />
            )}
            {hasOutline ? (
              <button
                type="button"
                className="viewer-outline-toggle"
                aria-expanded={outlineOpen}
                onClick={onToggleOutline}
              >
                On this page
              </button>
            ) : null}
            {appearance?.footer || appearance?.footerLinks?.length ? (
              <footer className="viewer-site-footer">
                {appearance.footer ? <p>{appearance.footer}</p> : null}
                <nav aria-label="Footer links" className="viewer-site-links">
                  {appearance.footerLinks?.map((link, index) => (
                    <a key={index} href={link.url}>
                      {link.label}
                    </a>
                  ))}
                </nav>
              </footer>
            ) : null}
          </main>
          {hasOutline ? (
            <div className="viewer-outline-pane">
              <Outline
                headings={headings}
                activeId={activeHeadingId}
                onNavigate={onOutlineNavigate}
              />
            </div>
          ) : null}
        </div>
      </div>

      {includeSearchShell ? (
        <StaticSearchShell resolvedTheme={resolvedTheme} />
      ) : null}
      <noscript>
        <style>{`.viewer-nav-list[hidden]{display:block!important;}`}</style>
      </noscript>
    </div>
  );
}

function StaticSearchShell({
  resolvedTheme,
}: {
  resolvedTheme: "light" | "dark";
}) {
  return (
    <div
      className="viewer-search-overlay"
      data-theme={resolvedTheme}
      data-static-search="true"
      hidden
      role="presentation"
    >
      <button
        type="button"
        className="viewer-search-backdrop"
        aria-label="Close search"
        tabIndex={-1}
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
          aria-label="Search pages and headings"
          placeholder="Search pages and headings..."
          aria-autocomplete="list"
          aria-controls="viewer-search-results"
        />
        <ul
          id="viewer-search-results"
          className="viewer-search-results"
          role="listbox"
        >
          <li className="viewer-search-empty">Type to search this project</li>
        </ul>
      </div>
    </div>
  );
}
