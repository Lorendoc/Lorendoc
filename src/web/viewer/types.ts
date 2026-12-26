import type { Appearance } from "../../service/projects/appearance";
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface Heading {
  id: string;
  title: string;
  level: HeadingLevel;
}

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

export type ViewerThemePreference = "light" | "dark" | "system";
