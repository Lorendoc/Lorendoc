import type { Appearance } from "../service/projects/appearance.js";

export interface ProjectRecord {
  appearance?: Appearance;
  title: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  pageCount?: number;
}

export interface Page {
  id: string;
  title: string;
  slug: string;
  file: string;
  children?: Page[];
}

export type PageNode = Page;

export interface NavigationDiagnostic {
  code: string;
  message: string;
  path?: string;
  id?: string;
}

export interface NavigationDocument {
  schemaVersion: 1;
  items: Page[];
}

export interface DocumentPayload extends Page {
  content: string;
  revision: string;
}

export interface AssetSummary {
  id: string;
  name: string;
  file: string;
  size: number;
  mediaType: string;
  createdAt: string;
  usedBy?: Array<{ id: string; title: string }>;
}

export interface DeletePreview {
  page: Page;
  descendantCount: number;
  referencedBy: Array<{ id: string; title: string }>;
}

export interface PreviewHeading {
  id: string;
  title: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
}

export interface PreviewDiagnostic {
  severity: "warning" | "error";
  code: string;
  message: string;
  line?: number;
  column?: number;
}

export interface PreviewDocument {
  html: string;
  headings: PreviewHeading[];
  links: Array<{
    href: string;
    kind: string;
    targetPageId?: string;
    fragment?: string;
  }>;
  assets: Array<{
    href: string;
    fileName?: string;
    resolved: boolean;
  }>;
  plainText: string;
  diagnostics: PreviewDiagnostic[];
}
