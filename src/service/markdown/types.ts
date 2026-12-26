export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface Heading {
  id: string;
  title: string;
  level: HeadingLevel;
}

export type DocumentLinkKind =
  "internal" | "external" | "anchor" | "asset" | "unsafe";

export interface DocumentLink {
  href: string;
  kind: DocumentLinkKind;
  targetPageId?: string;
  fragment?: string;
  title?: string;
}

export interface AssetReference {
  href: string;
  fileName?: string;
  resolved: boolean;
}

export type DiagnosticSeverity = "warning" | "error";

export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  line?: number;
  column?: number;
}

export interface CompiledDocument {
  html: string;
  headings: Heading[];
  links: DocumentLink[];
  assets: AssetReference[];
  plainText: string;
  diagnostics: Diagnostic[];
}

export interface PageReference {
  id: string;
  file: string;
}

export interface ResolvePageUrlTarget {
  pageId: string;
  query: string;
  fragment: string;
}

export interface CompilationContext {
  projectSlug: string;
  pageId: string;
  fileName: string;
  pages: PageReference[];
  resolvePageUrl: (target: ResolvePageUrlTarget) => string | Promise<string>;
  resolveAssetUrl: (
    fileName: string,
  ) => string | undefined | Promise<string | undefined>;
}

export interface CompileOptions {
  context?: CompilationContext;
  highlighting?: boolean;
}

export const MAX_MARKDOWN_BYTES = 1_048_576;
export const MAX_HIGHLIGHT_CODE_CHARS = 100_000;
export const MAX_HIGHLIGHT_BLOCKS = 100;

export const DIAGNOSTIC_CODES = {
  UNKNOWN_CARD_ICON: "UNKNOWN_CARD_ICON",
  BROKEN_INTERNAL_LINK: "BROKEN_INTERNAL_LINK",
  MISSING_ASSET: "MISSING_ASSET",
  UNKNOWN_CODE_LANGUAGE: "UNKNOWN_CODE_LANGUAGE",
  DUPLICATE_ANCHOR: "DUPLICATE_ANCHOR",
  INVALID_ANCHOR: "INVALID_ANCHOR",
  UNSAFE_URL: "UNSAFE_URL",
  UNSUPPORTED_HTML: "UNSUPPORTED_HTML",
  DOCUMENT_TOO_LARGE: "DOCUMENT_TOO_LARGE",
} as const;
