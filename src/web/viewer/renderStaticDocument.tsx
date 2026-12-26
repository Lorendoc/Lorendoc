import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { collectAncestorIds } from "./navigationState";
import type {
  Heading,
  ViewerLink,
  ViewerNavigationItem,
  ViewerPage,
  ViewerProject,
} from "./types";
import { ViewerDocument } from "./ViewerDocument";

export interface RenderStaticDocumentInput {
  project: ViewerProject;
  navigation: ViewerNavigationItem[];
  page: ViewerPage;
  articleHtml: string;
  headings: Heading[];
  breadcrumbs: ViewerLink[];
  previous: ViewerLink | null;
  next: ViewerLink | null;
  pageDepth: number;
}

export function renderStaticDocument(input: RenderStaticDocumentInput): string {
  const expandedIds = new Set(
    collectAncestorIds(input.navigation, input.page.id),
  );

  return renderToStaticMarkup(
    createElement(ViewerDocument, {
      project: input.project,
      navigation: input.navigation,
      page: input.page,
      articleHtml: input.articleHtml,
      headings: input.headings,
      breadcrumbs: input.breadcrumbs,
      previous: input.previous,
      next: input.next,
      theme: input.project.appearance?.theme ?? "system",
      resolvedTheme:
        input.project.appearance?.theme === "light" ? "light" : "dark",
      expandedIds,
      activeHeadingId: null,
      navOpen: false,
      outlineOpen: false,
      allowNativeNavigation: true,
      includeSearchShell: true,
      pageDepth: input.pageDepth,
      onThemeChange: () => undefined,
      onOpenSearch: () => undefined,
      onToggleNav: () => undefined,
      onToggleOutline: () => undefined,
      onToggleExpanded: () => undefined,
      onNavigate: () => undefined,
      onOutlineNavigate: () => undefined,
    }),
  );
}
