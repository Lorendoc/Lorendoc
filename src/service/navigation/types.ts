export const MAX_PAGE_DEPTH = 16;

export interface Page {
  id: string;
  title: string;
  slug: string;
  file: string;
  children?: Page[];
}

export type PageNode = Page;

export interface NavigationDocument {
  schemaVersion: 1;
  items: Page[];
}

export interface NavigationLocation {
  parentId: string | null;
  index: number;
}

export interface NavigationDiagnostic {
  code:
    | "MISSING_FILE"
    | "UNKNOWN_ENTRY"
    | "DUPLICATE_ID"
    | "DUPLICATE_FILE"
    | "INVALID_METADATA";
  message: string;
  path?: string;
  id?: string;
}

export interface NavigationSnapshot {
  navigation: NavigationDocument;
  diagnostics: NavigationDiagnostic[];
  pagePaths: Map<string, string>;
}
