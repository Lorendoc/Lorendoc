import type { Heading } from "../markdown/types.js";
import type { Appearance } from "../projects/appearance.js";

export interface ViewerLink {
  title: string;
  href: string;
}

export interface ViewerProject {
  appearance?: Appearance;
  logoHref?: string;
  faviconHref?: string;
  title: string;
  slug: string;
}

export interface ViewerPage {
  id: string;
  title: string;
  href: string;
}

export interface ViewerArticle {
  html: string;
  headings: Heading[];
}

export interface ViewerNavigationItem {
  id: string;
  title: string;
  href: string;
  children?: ViewerNavigationItem[];
}

export interface ViewerPageData {
  status: "ok";
  project: ViewerProject;
  navigation: ViewerNavigationItem[];
  page: ViewerPage;
  article: ViewerArticle;
  breadcrumbs: ViewerLink[];
  previous: ViewerLink | null;
  next: ViewerLink | null;
}

export interface ViewerEmptyData {
  status: "empty";
  project: ViewerProject;
}

export interface ViewerErrorData {
  status: "error";
  project: ViewerProject;
  navigation: ViewerNavigationItem[];
  page: ViewerPage | null;
  breadcrumbs: ViewerLink[];
  message: string;
}

export type ViewerResponse = ViewerPageData | ViewerEmptyData | ViewerErrorData;

export interface ViewerSearchHeading {
  title: string;
  href: string;
}

export interface ViewerSearchEntry {
  pageId: string;
  title: string;
  slug: string;
  breadcrumbs: string;
  href: string;
  headings: ViewerSearchHeading[];
}

export interface ViewerSearchIndex {
  projectSlug: string;
  generatedAt: string;
  entries: ViewerSearchEntry[];
}
