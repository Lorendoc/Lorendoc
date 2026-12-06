export type EditorRoute =
  | { kind: "root" }
  | { kind: "project"; projectSlug: string }
  | { kind: "page"; projectSlug: string; pageId: string }
  | { kind: "unknown"; pathname: string };

export function parseEditorRoute(pathname: string): EditorRoute {
  const normalized =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;

  if (normalized === "/" || normalized === "") {
    return { kind: "root" };
  }

  const segments = normalized
    .split("/")
    .filter((segment) => segment.length > 0);
  if (segments[0] !== "projects" || segments[1] === undefined) {
    return { kind: "unknown", pathname: normalized };
  }

  const projectSlug = decodeURIComponent(segments[1]);

  if (segments.length === 2) {
    return { kind: "project", projectSlug };
  }

  if (
    segments.length === 4 &&
    segments[2] === "pages" &&
    segments[3] !== undefined
  ) {
    return {
      kind: "page",
      projectSlug,
      pageId: decodeURIComponent(segments[3]),
    };
  }

  return { kind: "unknown", pathname: normalized };
}

export function buildProjectPath(projectSlug: string): string {
  return `/projects/${encodeURIComponent(projectSlug)}`;
}

export function buildPagePath(projectSlug: string, pageId: string): string {
  return `/projects/${encodeURIComponent(projectSlug)}/pages/${encodeURIComponent(pageId)}`;
}

export function buildEditorPath(
  projectSlug: string | null,
  pageId: string | null,
): string {
  if (projectSlug === null) {
    return "/";
  }

  if (pageId === null) {
    return buildProjectPath(projectSlug);
  }

  return buildPagePath(projectSlug, pageId);
}
