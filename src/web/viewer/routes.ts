export type ViewerRoute =
  | { kind: "viewer"; projectSlug: string; slugPath: string[] }
  | { kind: "other"; pathname: string };

export function isViewerPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  return normalized === "/view" || normalized.startsWith("/view/");
}

export function parseViewerRoute(pathname: string): ViewerRoute {
  const normalized = normalizePathname(pathname);
  const segments = normalized
    .split("/")
    .filter((segment) => segment.length > 0);

  if (segments[0] !== "view" || segments[1] === undefined) {
    return { kind: "other", pathname: normalized };
  }

  const projectSlug = safeDecode(segments[1]);
  const slugPath = segments
    .slice(2)
    .map((segment) => safeDecode(segment))
    .filter((segment) => segment !== "." && segment !== "..");

  return { kind: "viewer", projectSlug, slugPath };
}

export function buildViewerHref(
  projectSlug: string,
  slugPath: string[] = [],
  fragment = "",
): string {
  const base = `/view/${encodeURIComponent(projectSlug)}`;
  const path =
    slugPath.length === 0
      ? base
      : `${base}/${slugPath.map((segment) => encodeURIComponent(segment)).join("/")}`;
  return fragment.length === 0
    ? path
    : `${path}#${encodeURIComponent(fragment)}`;
}

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname.length === 0 ? "/" : pathname;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
