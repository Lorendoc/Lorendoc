import { posix } from "node:path";

/**
 * Build a site-root absolute Clean URL path with trailing slash.
 * Example: ["getting-started", "installation"] -> "/getting-started/installation/"
 */
export function buildCleanUrl(slugPath: string[]): string {
  if (slugPath.length === 0) {
    return "/";
  }
  return `/${slugPath.map(encodeURIComponent).join("/")}/`;
}

/**
 * Physical HTML output path relative to the build root.
 * Example: ["getting-started", "docker"] -> "getting-started/docker/index.html"
 */
export function buildOutputFile(slugPath: string[]): string {
  if (slugPath.length === 0) {
    return "index.html";
  }
  return `${slugPath.join("/")}/index.html`;
}

/**
 * Directory containing a page's index.html, using POSIX separators.
 * Root page lives at "".
 */
export function pageDirectory(slugPath: string[]): string {
  return slugPath.join("/");
}

/**
 * Relative URL from the current page directory to a site-root absolute path.
 * `fromSlugPath` is the slug path of the current page (not including index.html).
 * `toAbsolutePath` is either a Clean URL ("/introduction/") or a static path
 * ("/static/viewer.css", "/assets/images/a.png").
 */
export function relativeUrl(
  fromSlugPath: string[],
  toAbsolutePath: string,
): string {
  const fromDir = pageDirectory(fromSlugPath);
  const { pathname, search, hash } = splitHref(toAbsolutePath);
  const normalizedTarget = normalizeSitePath(pathname);

  if (normalizedTarget === "") {
    const relative =
      fromDir.length === 0 ? "./" : "../".repeat(fromSlugPath.length);
    return `${relative}${search}${hash}`;
  }

  const fromPosix = fromDir.length === 0 ? "." : fromDir;
  let relative = posix.relative(fromPosix, normalizedTarget);
  relative = relative.split("\\").join("/");

  if (relative.length === 0) {
    relative = ".";
  }

  // Directory targets need a trailing slash for Clean URLs.
  if (
    !relative.endsWith("/") &&
    !hasFileExtension(relative) &&
    !relative.includes("?")
  ) {
    relative = `${relative}/`;
  }

  if (!relative.startsWith(".") && !relative.startsWith("/")) {
    relative = `./${relative}`;
  }

  return `${relative}${search}${hash}`;
}

/**
 * Site-root path without leading slash, suitable for search index entries.
 * Example: "/getting-started/docker/" -> "getting-started/docker/"
 * Example: "/getting-started/docker/#req" -> "getting-started/docker/#req"
 */
export function siteRootRelativePath(absoluteUrl: string): string {
  const { pathname, search, hash } = splitHref(absoluteUrl);
  const normalized = normalizeSitePath(pathname);
  if (normalized.length === 0) {
    return search.length === 0 && hash.length === 0 ? "" : `${search}${hash}`;
  }
  return `${normalized}/${search}${hash}`;
}

function normalizeSitePath(pathname: string): string {
  let value = pathname.trim();
  if (value.startsWith("/")) {
    value = value.slice(1);
  }
  if (value.endsWith("/")) {
    value = value.slice(0, -1);
  }
  if (value === "." || value === "") {
    return "";
  }
  return value
    .split("/")
    .filter(
      (segment) => segment.length > 0 && segment !== "." && segment !== "..",
    )
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");
}

function splitHref(href: string): {
  pathname: string;
  search: string;
  hash: string;
} {
  const hashIndex = href.indexOf("#");
  const queryIndex = href.indexOf("?");
  let cut = href.length;
  if (hashIndex >= 0) {
    cut = Math.min(cut, hashIndex);
  }
  if (queryIndex >= 0) {
    cut = Math.min(cut, queryIndex);
  }

  const pathname = href.slice(0, cut);
  let search = "";
  let hash = "";

  if (queryIndex >= 0 && (hashIndex < 0 || queryIndex < hashIndex)) {
    const queryEnd = hashIndex >= 0 ? hashIndex : href.length;
    search = href.slice(queryIndex, queryEnd);
  }
  if (hashIndex >= 0) {
    hash = href.slice(hashIndex);
  }

  return { pathname, search, hash };
}

function hasFileExtension(path: string): boolean {
  const base = path.split("/").pop() ?? path;
  return base.includes(".") && !base.endsWith(".");
}
