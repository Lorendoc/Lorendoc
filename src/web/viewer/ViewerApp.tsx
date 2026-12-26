/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiError, getViewerPage, getViewerSearchIndex } from "../client/api";
import { Search } from "./components/Search";
import { collectAncestorIds } from "./navigationState";
import { parseViewerRoute } from "./routes";
import { pickActiveHeadingId, prefersReducedMotion } from "./scrollspy";
import { filterSearchIndex } from "./searchFilter";
import {
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  systemPrefersDark,
} from "./theme";
import type {
  ViewerResponse,
  ViewerSearchIndex,
  ViewerThemePreference,
} from "./types";
import { ViewerDocument } from "./ViewerDocument";
import "./viewer.css";
import {
  initializeExtensions,
  revealContainers,
} from "../content/extensions/initialize";

export function ViewerApp() {
  const articleRef = useRef<HTMLElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [routePath, setRoutePath] = useState(() => window.location.pathname);
  const [response, setResponse] = useState<ViewerResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [themeOverride, setThemeOverride] = useState<ViewerThemePreference>();
  const [systemDark, setSystemDark] = useState(() => systemPrefersDark());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchIndex, setSearchIndex] = useState<ViewerSearchIndex | null>(
    null,
  );
  const [searchActiveIndex, setSearchActiveIndex] = useState(0);
  const loadTokenRef = useRef(0);

  const route = useMemo(() => parseViewerRoute(routePath), [routePath]);
  const theme =
    themeOverride ?? loadThemePreference(response?.project.appearance?.theme);
  const resolvedTheme = resolveTheme(theme, systemDark);
  function setTheme(value: ViewerThemePreference) {
    saveThemePreference(value);
    setThemeOverride(value);
  }

  const searchResults = useMemo(
    () => filterSearchIndex(searchIndex, searchQuery),
    [searchIndex, searchQuery],
  );

  useEffect(() => {
    const onPopState = (): void => {
      setRoutePath(window.location.pathname);
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => {
      setSystemDark(media.matches);
    };
    onChange();
    media.addEventListener("change", onChange);
    return () => {
      media.removeEventListener("change", onChange);
    };
  }, []);

  useEffect(() => {
    if (!response) return;
    const oldTitle = document.title;
    document.title = response.project.title;
    const icon = document.createElement("link");
    if (response.project.faviconHref) {
      icon.rel = "icon";
      icon.href = response.project.faviconHref;
      document.head.append(icon);
    }
    return () => {
      document.title = oldTitle;
      icon.remove();
    };
  }, [response]);

  const navigate = useCallback(
    (href: string, historyMode: "push" | "replace" = "push") => {
      const url = new URL(href, window.location.origin);
      if (historyMode === "replace") {
        window.history.replaceState(
          null,
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
      } else {
        window.history.pushState(
          null,
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
      }
      setRoutePath(url.pathname);
      setNavOpen(false);
      setOutlineOpen(false);
      setSearchOpen(false);

      if (url.hash.length > 1) {
        const id = decodeURIComponent(url.hash.slice(1));
        window.requestAnimationFrame(() => {
          scrollToHeading(id, mainScrollRef.current);
        });
      } else {
        const main = mainScrollRef.current;
        if (main !== null) {
          main.scrollTo({
            top: 0,
            behavior: prefersReducedMotion() ? "auto" : "smooth",
          });
        }
      }
    },
    [],
  );

  const handleOutlineNavigate = useCallback((headingId: string) => {
    const url = `${window.location.pathname}${window.location.search}#${encodeURIComponent(headingId)}`;
    window.history.pushState(null, "", url);
    scrollToHeading(headingId, mainScrollRef.current);
    setOutlineOpen(false);
  }, []);

  useEffect(() => {
    if (route.kind !== "viewer") {
      setLoadError("Invalid documentation URL");
      setLoading(false);
      return;
    }

    const token = loadTokenRef.current + 1;
    loadTokenRef.current = token;
    setLoading(true);
    setLoadError(null);

    const path = route.slugPath.join("/");
    void getViewerPage(route.projectSlug, path)
      .then((data) => {
        if (loadTokenRef.current !== token) {
          return;
        }
        setResponse(data);
        setLoading(false);

        if (data.status === "ok" && route.slugPath.length === 0) {
          const canonical = new URL(data.page.href, window.location.origin);
          if (canonical.pathname !== window.location.pathname) {
            window.history.replaceState(
              null,
              "",
              `${canonical.pathname}${window.location.search}${window.location.hash}`,
            );
          }
        }

        if (data.status === "ok" || data.status === "error") {
          const pageId = data.page?.id;
          if (pageId !== undefined) {
            setExpandedIds((current) => {
              const next = new Set(current);
              for (const id of collectAncestorIds(data.navigation, pageId)) {
                next.add(id);
              }
              return next;
            });
          }
        }

        const hash = window.location.hash;
        if (hash.length > 1) {
          window.requestAnimationFrame(() => {
            scrollToHeading(
              decodeURIComponent(hash.slice(1)),
              mainScrollRef.current,
            );
          });
        } else if (mainScrollRef.current !== null) {
          mainScrollRef.current.scrollTop = 0;
        }
      })
      .catch((error: unknown) => {
        if (loadTokenRef.current !== token) {
          return;
        }
        setResponse(null);
        setLoading(false);
        setLoadError(
          error instanceof ApiError
            ? error.message
            : "Failed to load documentation",
        );
      });
  }, [route]);

  useEffect(() => {
    if (route.kind !== "viewer") {
      return;
    }
    let cancelled = false;
    void getViewerSearchIndex(route.projectSlug)
      .then((index) => {
        if (!cancelled) {
          setSearchIndex(index);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSearchIndex(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [route]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const isSearchHotkey =
        (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      if (isSearchHotkey) {
        event.preventDefault();
        setSearchOpen(true);
        setSearchQuery("");
        setSearchActiveIndex(0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (response?.status !== "ok") {
      setActiveHeadingId(null);
      return;
    }

    const outlineHeadings = response.article.headings.filter(
      (heading) => heading.level >= 2 && heading.level <= 4,
    );
    if (outlineHeadings.length === 0) {
      setActiveHeadingId(null);
      return;
    }

    const headerOffset = 24;
    const container = mainScrollRef.current;
    if (container === null) {
      return;
    }

    const updateActive = (): void => {
      const article = articleRef.current;
      const scrollRoot = mainScrollRef.current;
      if (article === null || scrollRoot === null) {
        return;
      }

      const rootRect = scrollRoot.getBoundingClientRect();
      const positions = outlineHeadings
        .map((heading) => {
          const element = document.getElementById(heading.id);
          if (element === null) {
            return null;
          }
          const top =
            element.getBoundingClientRect().top -
            rootRect.top +
            scrollRoot.scrollTop;
          return { id: heading.id, top };
        })
        .filter(
          (entry): entry is { id: string; top: number } => entry !== null,
        );

      const articleRect = article.getBoundingClientRect();
      const articleBottom =
        articleRect.bottom - rootRect.top + scrollRoot.scrollTop;
      const viewportBottom = scrollRoot.scrollTop + scrollRoot.clientHeight;
      const scrollOffset = scrollRoot.scrollTop + headerOffset;

      setActiveHeadingId(
        pickActiveHeadingId(
          positions,
          scrollOffset,
          articleBottom,
          viewportBottom,
        ),
      );
    };

    updateActive();
    container.addEventListener("scroll", updateActive, { passive: true });
    window.addEventListener("resize", updateActive);
    return () => {
      container.removeEventListener("scroll", updateActive);
      window.removeEventListener("resize", updateActive);
    };
  }, [response]);

  useEffect(() => {
    const article = articleRef.current;
    if (article === null) {
      return;
    }

    function handleClick(event: MouseEvent): void {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const copyButton = target.closest(".code-copy");
      if (copyButton instanceof HTMLButtonElement) {
        event.preventDefault();
        const block = copyButton.closest(".code-block");
        const code =
          block?.querySelector("pre code") ?? block?.querySelector("code");
        const text = code?.textContent ?? "";
        void navigator.clipboard.writeText(text).then(() => {
          const previous = copyButton.textContent;
          copyButton.textContent = "Copied";
          window.setTimeout(() => {
            copyButton.textContent = previous;
          }, 1200);
        });
        return;
      }

      const headingAnchor = target.closest("a.heading-anchor");
      if (headingAnchor instanceof HTMLAnchorElement) {
        event.preventDefault();
        const href = headingAnchor.getAttribute("href") ?? "";
        const fragment = href.startsWith("#")
          ? decodeURIComponent(href.slice(1))
          : href;
        const url = `${window.location.pathname}${window.location.search}#${encodeURIComponent(fragment)}`;
        void navigator.clipboard.writeText(
          new URL(url, window.location.origin).toString(),
        );
        return;
      }

      const anchor = target.closest("a");
      if (!(anchor instanceof HTMLAnchorElement)) {
        return;
      }

      const href = anchor.getAttribute("href");
      if (href === null || href.length === 0) {
        return;
      }

      if (href.startsWith("#")) {
        event.preventDefault();
        handleOutlineNavigate(decodeURIComponent(href.slice(1)));
        return;
      }

      try {
        const url = new URL(href, window.location.origin);
        if (
          url.origin === window.location.origin &&
          url.pathname.startsWith("/view/")
        ) {
          event.preventDefault();
          navigate(`${url.pathname}${url.search}${url.hash}`);
        }
      } catch {
        // Keep default navigation for invalid URLs.
      }
    }

    const disposeExtensions = initializeExtensions(article);
    article.addEventListener("click", handleClick);
    return () => {
      disposeExtensions();
      article.removeEventListener("click", handleClick);
    };
  }, [handleOutlineNavigate, navigate, response]);

  if (loading && response === null) {
    return <main className="viewer-loading">Loading documentation...</main>;
  }

  if (loadError !== null && response === null) {
    return (
      <main className="viewer-loading">
        <div>
          <h1>Documentation unavailable</h1>
          <p>{loadError}</p>
        </div>
      </main>
    );
  }

  if (response === null) {
    return <main className="viewer-loading">Loading documentation...</main>;
  }

  if (response.status === "empty") {
    return (
      <>
        <ViewerDocument
          project={response.project}
          navigation={[]}
          page={null}
          articleHtml=""
          headings={[]}
          breadcrumbs={[]}
          previous={null}
          next={null}
          theme={theme}
          resolvedTheme={resolvedTheme}
          expandedIds={expandedIds}
          activeHeadingId={null}
          navOpen={navOpen}
          outlineOpen={outlineOpen}
          mainScrollRef={mainScrollRef}
          onThemeChange={setTheme}
          onOpenSearch={() => {
            setSearchOpen(true);
          }}
          onToggleNav={() => {
            setNavOpen((value) => !value);
          }}
          onToggleOutline={() => {
            setOutlineOpen((value) => !value);
          }}
          onToggleExpanded={() => undefined}
          onNavigate={navigate}
          onOutlineNavigate={handleOutlineNavigate}
        />
        <Search
          open={searchOpen}
          query={searchQuery}
          results={searchResults}
          activeIndex={searchActiveIndex}
          resolvedTheme={resolvedTheme}
          onQueryChange={(query) => {
            setSearchQuery(query);
            setSearchActiveIndex(0);
          }}
          onActiveIndexChange={setSearchActiveIndex}
          onClose={() => {
            setSearchOpen(false);
          }}
          onSelect={(href) => {
            navigate(href);
          }}
        />
      </>
    );
  }

  const page = response.page;
  const navigation = response.navigation;
  const breadcrumbs = response.breadcrumbs;
  const articleHtml = response.status === "ok" ? response.article.html : "";
  const headings = response.status === "ok" ? response.article.headings : [];
  const previous = response.status === "ok" ? response.previous : null;
  const next = response.status === "ok" ? response.next : null;
  const statusMessage =
    response.status === "error" ? response.message : loadError;

  return (
    <>
      <ViewerDocument
        project={response.project}
        navigation={navigation}
        page={page}
        articleHtml={articleHtml}
        headings={headings}
        breadcrumbs={breadcrumbs}
        previous={previous}
        next={next}
        theme={theme}
        resolvedTheme={resolvedTheme}
        expandedIds={expandedIds}
        activeHeadingId={activeHeadingId}
        navOpen={navOpen}
        outlineOpen={outlineOpen}
        statusMessage={statusMessage}
        articleRef={articleRef}
        mainScrollRef={mainScrollRef}
        onThemeChange={setTheme}
        onOpenSearch={() => {
          setSearchOpen(true);
          setSearchQuery("");
          setSearchActiveIndex(0);
        }}
        onToggleNav={() => {
          setNavOpen((value) => !value);
        }}
        onToggleOutline={() => {
          setOutlineOpen((value) => !value);
        }}
        onToggleExpanded={(pageId) => {
          setExpandedIds((current) => {
            const next = new Set(current);
            if (next.has(pageId)) {
              next.delete(pageId);
            } else {
              next.add(pageId);
            }
            return next;
          });
        }}
        onNavigate={navigate}
        onOutlineNavigate={handleOutlineNavigate}
      />
      <Search
        open={searchOpen}
        query={searchQuery}
        results={searchResults}
        activeIndex={searchActiveIndex}
        resolvedTheme={resolvedTheme}
        onQueryChange={(query) => {
          setSearchQuery(query);
          setSearchActiveIndex(0);
        }}
        onActiveIndexChange={setSearchActiveIndex}
        onClose={() => {
          setSearchOpen(false);
        }}
        onSelect={(href) => {
          navigate(href);
        }}
      />
    </>
  );
}

function scrollToHeading(
  headingId: string,
  scrollRoot: HTMLElement | null = null,
): void {
  const element = document.getElementById(headingId);
  if (element === null) {
    return;
  }
  revealContainers(element);

  if (scrollRoot === null) {
    element.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
    return;
  }

  const rootRect = scrollRoot.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const nextTop = elementRect.top - rootRect.top + scrollRoot.scrollTop - 16;
  scrollRoot.scrollTo({
    top: Math.max(0, nextTop),
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}
