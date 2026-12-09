import type { ViewerSearchIndex } from "./types";
import { filterSearchEntries, type SearchResultItem } from "./searchModel";

export type { SearchResultItem };

export function filterSearchIndex(
  index: ViewerSearchIndex | null,
  query: string,
): SearchResultItem[] {
  return filterSearchEntries(index, query);
}
