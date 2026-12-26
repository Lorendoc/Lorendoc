import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Heading } from "../markdown/types.js";
import { pathExists } from "../storage/fs.js";
import type {
  ViewerLink,
  ViewerNavigationItem,
  ViewerPage,
  ViewerProject,
} from "../viewer/types.js";

export interface RenderStaticPageInput {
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

type RenderFn = (input: RenderStaticPageInput) => string;

let cachedRender: RenderFn | undefined;

export async function renderStaticPage(
  input: RenderStaticPageInput,
): Promise<string> {
  const render = await loadRenderer();
  return render(input);
}

async function loadRenderer(): Promise<RenderFn> {
  if (cachedRender !== undefined) {
    return cachedRender;
  }

  const candidates = [
    // Prefer the Vite SSR bundle whenever it exists (dev and production).
    join(process.cwd(), "dist/viewer-renderer/renderStaticDocument.js"),
    join(
      fileURLToPath(new URL(".", import.meta.url)),
      "../../viewer-renderer/renderStaticDocument.js",
    ),
  ];

  for (const candidate of candidates) {
    if (await pathExists(candidate)) {
      const module = (await import(pathToFileURL(candidate).href)) as {
        renderStaticDocument: RenderFn;
      };
      cachedRender = module.renderStaticDocument;
      return cachedRender;
    }
  }

  // Last-resort development path for environments without the prebuilt bundle.
  const sourcePath = join(
    process.cwd(),
    "src/web/viewer/renderStaticDocument.tsx",
  );
  const module = (await import(pathToFileURL(sourcePath).href)) as {
    renderStaticDocument: RenderFn;
  };
  cachedRender = module.renderStaticDocument;
  return cachedRender;
}
