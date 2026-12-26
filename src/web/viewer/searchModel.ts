export interface SearchResultItem {
  key: string;
  title: string;
  breadcrumbs: string;
  href: string;
}

export interface FilterableSearchHeading {
  title: string;
  href: string;
}

export interface FilterableSearchEntry {
  pageId: string;
  title: string;
  slug: string;
  breadcrumbs: string;
  href: string;
  headings: FilterableSearchHeading[];
}

export interface FilterableSearchIndex {
  entries: FilterableSearchEntry[];
}

export function filterSearchEntries(
  index: FilterableSearchIndex | null,
  query: string,
): SearchResultItem[] {
  if (index === null) {
    return [];
  }

  const normalized = normalizeSearchText(query.trim());
  if (normalized.length === 0) {
    return [];
  }

  const results: SearchResultItem[] = [];

  for (const entry of index.entries) {
    if (matchesEntry(entry, normalized)) {
      results.push({
        key: `page:${entry.pageId}`,
        title: entry.title,
        breadcrumbs: entry.breadcrumbs,
        href: entry.href,
      });
      if (results.length === 50) return results;
    }

    for (const heading of entry.headings) {
      if (normalizeSearchText(heading.title).includes(normalized)) {
        results.push({
          key: `heading:${entry.pageId}:${heading.href}`,
          title: heading.title,
          breadcrumbs: entry.breadcrumbs,
          href: heading.href,
        });
        if (results.length === 50) return results;
      }
    }
  }

  return results;
}

function normalizeSearchText(value: string): string {
  return value.normalize("NFC").toLowerCase();
}

function matchesEntry(
  entry: FilterableSearchEntry,
  normalized: string,
): boolean {
  return (
    normalizeSearchText(entry.title).includes(normalized) ||
    normalizeSearchText(entry.slug).includes(normalized) ||
    normalizeSearchText(entry.breadcrumbs).includes(normalized)
  );
}
