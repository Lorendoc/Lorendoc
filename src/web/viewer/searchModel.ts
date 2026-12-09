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

  const normalized = query.trim().toLowerCase();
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
    }

    for (const heading of entry.headings) {
      if (heading.title.toLowerCase().includes(normalized)) {
        results.push({
          key: `heading:${entry.pageId}:${heading.href}`,
          title: heading.title,
          breadcrumbs: entry.breadcrumbs,
          href: heading.href,
        });
      }
    }
  }

  return results.slice(0, 50);
}

function matchesEntry(
  entry: FilterableSearchEntry,
  normalized: string,
): boolean {
  return (
    entry.title.toLowerCase().includes(normalized) ||
    entry.slug.toLowerCase().includes(normalized) ||
    entry.breadcrumbs.toLowerCase().includes(normalized)
  );
}
