export interface HeadingPosition {
  id: string;
  top: number;
}

/**
 * Pick the active heading for a scroll offset.
 * Prefers the last heading whose top is at or above the offset.
 * At the end of the article, keeps the last visible heading.
 */
export function pickActiveHeadingId(
  headings: HeadingPosition[],
  scrollOffset: number,
  articleBottom: number,
  viewportBottom: number,
): string | null {
  if (headings.length === 0) {
    return null;
  }

  if (viewportBottom >= articleBottom - 2) {
    return headings[headings.length - 1]?.id ?? null;
  }

  let active: string | null = headings[0]?.id ?? null;
  for (const heading of headings) {
    if (heading.top <= scrollOffset) {
      active = heading.id;
      continue;
    }
    break;
  }

  return active;
}

export function prefersReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
