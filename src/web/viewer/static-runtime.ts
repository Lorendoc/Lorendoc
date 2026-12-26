import "./viewer.css";
import { setDiagramBundle } from "../content/extensions/mermaid";
import {
  initializeExtensions,
  revealContainers,
} from "../content/extensions/initialize";
import { pickActiveHeadingId, prefersReducedMotion } from "./scrollspy";
import { keepSearchFocus, searchOptionId } from "./searchFocus";
import {
  filterSearchEntries,
  type FilterableSearchIndex,
  type SearchResultItem,
} from "./searchModel";
import {
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  systemPrefersDark,
} from "./theme";
import type { ViewerThemePreference } from "./types";

interface StaticSearchIndexFile {
  projectSlug: string;
  generatedAt: string;
  entries: Array<{
    title: string;
    path: string;
    breadcrumbs: string[];
    headings: Array<{ title: string; id: string }>;
    pageId: string;
    slug: string;
  }>;
}

const THEME_OPTIONS: ViewerThemePreference[] = ["system", "light", "dark"];

function boot(): void {
  const root = document.querySelector(".viewer");
  if (!(root instanceof HTMLElement)) {
    return;
  }

  const pageDepth = Number(root.dataset.pageDepth ?? "0");
  const main = document.querySelector(".viewer-main");
  const article = document.querySelector("#viewer-article");
  if (article instanceof HTMLElement) initializeExtensions(article);

  initTheme(root);
  initNavigation(root);
  initMobileNav(root);
  initOutline(root, main instanceof HTMLElement ? main : null);
  initCopyActions(article instanceof HTMLElement ? article : null);
  initSearch(root, pageDepth);
  initScrollspy(
    root,
    main instanceof HTMLElement ? main : null,
    article instanceof HTMLElement ? article : null,
  );
}

function initTheme(root: HTMLElement): void {
  const fallback = root.dataset.defaultTheme;
  let preference = loadThemePreference(
    fallback === "light" || fallback === "dark" ? fallback : "system",
  );
  let systemDark = systemPrefersDark();
  applyTheme(root, preference, systemDark);

  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", () => {
    systemDark = media.matches;
    applyTheme(root, preference, systemDark);
  });

  const menu = root.querySelector(".viewer-theme-menu");
  const button = root.querySelector(".viewer-theme-button");
  const dropdown = root.querySelector(".viewer-theme-dropdown");

  button?.addEventListener("click", () => {
    const open =
      dropdown instanceof HTMLElement && !dropdown.hasAttribute("hidden");
    if (dropdown instanceof HTMLElement) {
      if (open) {
        dropdown.setAttribute("hidden", "");
      } else {
        dropdown.removeAttribute("hidden");
      }
    }
    button.setAttribute("aria-expanded", open ? "false" : "true");
  });

  document.addEventListener("mousedown", (event) => {
    if (!(menu instanceof HTMLElement)) {
      return;
    }
    if (
      !menu.contains(event.target as Node) &&
      dropdown instanceof HTMLElement
    ) {
      dropdown.setAttribute("hidden", "");
      button?.setAttribute("aria-expanded", "false");
    }
  });

  root.querySelectorAll(".viewer-theme-option").forEach((option) => {
    option.addEventListener("click", () => {
      const value = option.getAttribute("data-theme-value");
      if (value === "light" || value === "dark" || value === "system") {
        preference = value;
        saveThemePreference(preference);
        applyTheme(root, preference, systemDark);
      }
      if (dropdown instanceof HTMLElement) {
        dropdown.setAttribute("hidden", "");
      }
      button?.setAttribute("aria-expanded", "false");
    });
  });

  // Ensure option data attributes exist for static markup without React handlers.
  root.querySelectorAll(".viewer-theme-option").forEach((option, index) => {
    if (!option.hasAttribute("data-theme-value")) {
      const value = THEME_OPTIONS[index];
      if (value !== undefined) {
        option.setAttribute("data-theme-value", value);
      }
    }
  });
}

function applyTheme(
  root: HTMLElement,
  preference: ViewerThemePreference,
  systemDark: boolean,
): void {
  const resolved = resolveTheme(preference, systemDark);
  root
    .querySelector(".viewer-theme-button")
    ?.setAttribute("data-resolved-theme", resolved);
  root.setAttribute("data-theme", resolved);
  document.documentElement.setAttribute("data-theme", resolved);

  root.querySelectorAll(".viewer-theme-option").forEach((option) => {
    const value = option.getAttribute("data-theme-value");
    const selected = value === preference;
    option.classList.toggle("is-active", selected);
    option.setAttribute("aria-checked", selected ? "true" : "false");
  });
}

function initNavigation(root: HTMLElement): void {
  root.querySelectorAll(".viewer-nav-expand").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest(".viewer-nav-item");
      const children = row?.querySelector(":scope > .viewer-nav-list");
      if (
        !(children instanceof HTMLElement) ||
        !(button instanceof HTMLButtonElement)
      ) {
        return;
      }
      const expanded = !children.hasAttribute("hidden");
      if (expanded) {
        children.setAttribute("hidden", "");
        button.setAttribute("aria-expanded", "false");
        const icon = button.querySelector("span");
        if (icon !== null) {
          icon.textContent = "▸";
        }
      } else {
        children.removeAttribute("hidden");
        button.setAttribute("aria-expanded", "true");
        const icon = button.querySelector("span");
        if (icon !== null) {
          icon.textContent = "▾";
        }
      }
    });
  });
}

function initMobileNav(root: HTMLElement): void {
  const toggle = root.querySelector(".viewer-nav-toggle");
  const outlineToggle = root.querySelector(".viewer-outline-toggle");

  toggle?.addEventListener("click", () => {
    root.classList.toggle("nav-open");
    const open = root.classList.contains("nav-open");
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  });

  outlineToggle?.addEventListener("click", () => {
    root.classList.toggle("outline-open");
    const open = root.classList.contains("outline-open");
    outlineToggle.setAttribute("aria-expanded", open ? "true" : "false");
  });
}

function initOutline(root: HTMLElement, main: HTMLElement | null): void {
  root.querySelectorAll(".viewer-outline a").forEach((link) => {
    link.addEventListener("click", (event) => {
      const href = link.getAttribute("href");
      if (href === null || !href.startsWith("#")) {
        return;
      }
      event.preventDefault();
      const id = decodeURIComponent(href.slice(1));
      scrollToHeading(id, main);
      history.pushState(null, "", `#${encodeURIComponent(id)}`);
      root.classList.remove("outline-open");
    });
  });
}

function initCopyActions(article: HTMLElement | null): void {
  if (article === null) {
    return;
  }

  article.addEventListener("click", (event) => {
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
    }
  });
}

function initSearch(root: HTMLElement, pageDepth: number): void {
  const overlayNode = root.querySelector('[data-static-search="true"]');
  if (!(overlayNode instanceof HTMLElement)) {
    return;
  }
  const overlay: HTMLElement = overlayNode;

  const input = overlay.querySelector(".viewer-search-input");
  const dialog = overlay.querySelector(".viewer-search-dialog");
  const resultsList = overlay.querySelector("#viewer-search-results");
  const openTriggers = root.querySelectorAll(".viewer-search-trigger");
  let index: FilterableSearchIndex | null = null;
  let loading: Promise<void> | null = null;
  let activeIndex = 0;
  let results: SearchResultItem[] = [];
  let previousFocus: Element | null = null;

  function openSearch(): void {
    if (!overlay.hasAttribute("hidden")) return;
    previousFocus = document.activeElement;
    overlay.removeAttribute("hidden");
    if (input instanceof HTMLInputElement) {
      input.value = "";
      input.focus();
    }
    renderResults("");
    void ensureIndex().then(() => {
      if (!overlay.hasAttribute("hidden") && input instanceof HTMLInputElement)
        renderResults(input.value);
    });
  }

  function closeSearch(): void {
    overlay.setAttribute("hidden", "");
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
      previousFocus.focus({ preventScroll: true });
  }

  if (dialog instanceof HTMLElement)
    dialog.addEventListener("keydown", (event) => {
      keepSearchFocus(dialog, event);
    });

  openTriggers.forEach((trigger) => {
    trigger.addEventListener("click", (event) => {
      event.preventDefault();
      openSearch();
    });
  });

  overlay
    .querySelector(".viewer-search-backdrop")
    ?.addEventListener("click", () => {
      closeSearch();
    });

  document.addEventListener("keydown", (event) => {
    const isSearchHotkey =
      (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
    if (isSearchHotkey) {
      event.preventDefault();
      openSearch();
    }
    if (event.key === "Escape" && !overlay.hasAttribute("hidden")) {
      event.preventDefault();
      closeSearch();
    }
  });

  input?.addEventListener("input", () => {
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    renderResults(input.value);
  });

  input?.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent)) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.length === 0) {
        return;
      }
      activeIndex = (activeIndex + 1) % results.length;
      syncActive();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) {
        return;
      }
      activeIndex = (activeIndex - 1 + results.length) % results.length;
      syncActive();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const selected = results[activeIndex];
      if (selected !== undefined) {
        closeSearch();
        window.location.href = selected.href;
      }
    }
  });

  function syncActive(): void {
    if (!(resultsList instanceof HTMLElement)) {
      return;
    }
    if (results[activeIndex])
      input?.setAttribute("aria-activedescendant", searchOptionId(activeIndex));
    else input?.removeAttribute("aria-activedescendant");
    resultsList.querySelectorAll('[role="option"]').forEach((node, index) => {
      node
        .querySelector(".viewer-search-result")
        ?.classList.toggle("is-active", index === activeIndex);
      node.setAttribute(
        "aria-selected",
        index === activeIndex ? "true" : "false",
      );
    });
  }

  function renderResults(query: string): void {
    if (!(resultsList instanceof HTMLElement)) {
      return;
    }
    results = filterSearchEntries(index, query);
    activeIndex = 0;
    input?.removeAttribute("aria-activedescendant");
    resultsList.replaceChildren();

    if (query.trim().length === 0) {
      const empty = document.createElement("li");
      empty.className = "viewer-search-empty";
      empty.textContent = "Type to search this project";
      resultsList.append(empty);
      return;
    }

    if (results.length === 0) {
      const empty = document.createElement("li");
      empty.className = "viewer-search-empty";
      empty.textContent = "No results";
      resultsList.append(empty);
      return;
    }

    for (const [indexValue, result] of results.entries()) {
      const item = document.createElement("li");
      item.id = searchOptionId(indexValue);
      item.setAttribute("role", "option");
      item.setAttribute(
        "aria-selected",
        indexValue === activeIndex ? "true" : "false",
      );

      const button = document.createElement("button");
      button.type = "button";
      button.className = `viewer-search-result${indexValue === activeIndex ? " is-active" : ""}`;

      const title = document.createElement("span");
      title.className = "viewer-search-result-title";
      title.textContent = result.title;

      const path = document.createElement("span");
      path.className = "viewer-search-result-path";
      path.textContent = result.breadcrumbs;

      button.append(title, path);
      button.addEventListener("mouseenter", () => {
        activeIndex = indexValue;
        syncActive();
      });
      button.addEventListener("click", () => {
        closeSearch();
        window.location.href = result.href;
      });

      item.append(button);
      resultsList.append(item);
    }
    syncActive();
  }

  async function ensureIndex(): Promise<void> {
    if (index !== null) {
      return;
    }
    if (loading !== null) {
      await loading;
      return;
    }
    loading = (async () => {
      const href = `${"../".repeat(pageDepth)}static/search.json`;
      const response = await fetch(href);
      if (!response.ok) {
        index = { entries: [] };
        return;
      }
      const payload = (await response.json()) as StaticSearchIndexFile;
      index = {
        entries: payload.entries.map((entry) => ({
          pageId: entry.pageId,
          title: entry.title,
          slug: entry.slug,
          breadcrumbs: entry.breadcrumbs.join(" / "),
          href: resolveSearchHref(entry.path, pageDepth),
          headings: entry.headings.map((heading) => ({
            title: heading.title,
            href: resolveSearchHref(
              `${entry.path}#${encodeURIComponent(heading.id)}`,
              pageDepth,
            ),
          })),
        })),
      };
    })().catch(() => {
      index = null;
      loading = null;
    });
    await loading;
  }
}

function resolveSearchHref(pathFromRoot: string, pageDepth: number): string {
  const prefix = "../".repeat(pageDepth);
  if (pathFromRoot.startsWith("#") || pathFromRoot.startsWith("?")) {
    return pathFromRoot;
  }
  if (pathFromRoot.length === 0) {
    return prefix.length === 0 ? "./" : prefix;
  }
  return `${prefix}${pathFromRoot}`;
}

function initScrollspy(
  root: HTMLElement,
  main: HTMLElement | null,
  article: HTMLElement | null,
): void {
  if (main === null || article === null) {
    return;
  }

  const outlineLinks = Array.from(
    root.querySelectorAll<HTMLAnchorElement>(".viewer-outline a"),
  );
  if (outlineLinks.length === 0) {
    return;
  }

  const headingIds = outlineLinks
    .map((link) => {
      const href = link.getAttribute("href") ?? "";
      return href.startsWith("#") ? decodeURIComponent(href.slice(1)) : "";
    })
    .filter((id) => id.length > 0);

  const headerOffset = 24;

  const updateActive = (): void => {
    const rootRect = main.getBoundingClientRect();
    const positions = headingIds
      .map((id) => {
        const element = document.getElementById(id);
        if (element === null) {
          return null;
        }
        const top =
          element.getBoundingClientRect().top - rootRect.top + main.scrollTop;
        return { id, top };
      })
      .filter((entry): entry is { id: string; top: number } => entry !== null);

    const articleRect = article.getBoundingClientRect();
    const articleBottom = articleRect.bottom - rootRect.top + main.scrollTop;
    const viewportBottom = main.scrollTop + main.clientHeight;
    const active = pickActiveHeadingId(
      positions,
      main.scrollTop + headerOffset,
      articleBottom,
      viewportBottom,
    );

    outlineLinks.forEach((link) => {
      const href = link.getAttribute("href") ?? "";
      const id = href.startsWith("#") ? decodeURIComponent(href.slice(1)) : "";
      const isActive = id === active;
      link.parentElement?.classList.toggle("is-active", isActive);
      if (isActive) {
        link.setAttribute("aria-current", "location");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  };

  updateActive();
  main.addEventListener("scroll", updateActive, { passive: true });
  window.addEventListener("resize", updateActive);
}

function scrollToHeading(
  headingId: string,
  scrollRoot: HTMLElement | null,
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
    top: nextTop,
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}

if (document.currentScript instanceof HTMLScriptElement) {
  setDiagramBundle(new URL("mermaid.min.js", document.currentScript.src).href);
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
