import type { FastifyBaseLogger } from "fastify";

import { requireRevision, revisionOf } from "../storage/revision.js";
import type { ProjectStore } from "../projects/store.js";
import { AppError, nowIso, withProjectLock } from "../storage/fs.js";
import {
  assertDepthAllowed,
  clonePages,
  containsPage,
  extractPage,
  findPageById,
  findPageLocation,
  getChildrenForParent,
  pageDepth,
  sanitizeStoredNavigation,
  subtreeHeight,
  withPageNodes,
} from "./layout.js";
import type {
  NavigationDocument,
  NavigationSnapshot,
  PageNode,
} from "./types.js";

export interface MovePageInput {
  pageId: string;
  parentId: string | null;
  index: number;
  baseRevision?: string | undefined;
}

export class NavigationService {
  constructor(
    private readonly projects: ProjectStore,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async getNavigation(projectSlug: string): Promise<{
    navigation: NavigationDocument;
    items: PageNode[];
    diagnostics: NavigationSnapshot["diagnostics"];
  }> {
    const snapshot = await this.projects.readNavigationSnapshot(projectSlug);
    return {
      navigation: snapshot.navigation,
      items: withPageNodes(snapshot.navigation.items),
      diagnostics: snapshot.diagnostics,
    };
  }

  async renamePage(
    projectSlug: string,
    pageId: string,
    title: string,
    baseRevision?: string,
  ): Promise<PageNode> {
    return withProjectLock(projectSlug, async () => {
      const navigation = await this.projects.readNavigation(projectSlug);
      requireRevision(revisionOf(navigation), baseRevision);
      const page = findPageById(navigation.items, pageId);
      if (page === undefined) {
        throw new AppError(404, "PAGE_NOT_FOUND", "Page not found");
      }

      page.title = sanitizeTitle(title);
      await this.projects.writeNavigation(projectSlug, navigation);
      await touchProject(this.projects, projectSlug);
      return { ...page };
    });
  }

  async movePage(
    projectSlug: string,
    input: MovePageInput,
  ): Promise<{ navigation: NavigationDocument; items: PageNode[] }> {
    return withProjectLock(projectSlug, async () => {
      const navigation = await this.projects.readNavigation(projectSlug);
      requireRevision(revisionOf(navigation), input.baseRevision);
      const tree = clonePages(navigation.items);
      const location = findPageLocation(tree, input.pageId);
      if (location === undefined) {
        throw new AppError(404, "PAGE_NOT_FOUND", "Page not found");
      }

      const extracted = extractPage(tree, input.pageId);
      if (extracted === undefined) {
        throw new AppError(404, "PAGE_NOT_FOUND", "Page not found");
      }

      if (input.parentId !== null) {
        if (input.parentId === extracted.id) {
          throw new AppError(
            409,
            "INVALID_MOVE",
            "A page cannot be moved inside itself",
          );
        }
        const targetParent = findPageById(tree, input.parentId);
        if (targetParent === undefined) {
          throw new AppError(404, "PAGE_NOT_FOUND", "Target page not found");
        }
        if (
          extracted.children !== undefined &&
          containsPage(extracted.children, input.parentId)
        ) {
          throw new AppError(
            409,
            "INVALID_MOVE",
            "A page cannot be moved inside one of its descendants",
          );
        }

        const parentDepth = pageDepth(tree, input.parentId) ?? 0;
        assertDepthAllowed(parentDepth + subtreeHeight(extracted));
      } else {
        assertDepthAllowed(subtreeHeight(extracted));
      }

      const target = getChildrenForParent(
        { schemaVersion: 1, items: tree },
        input.parentId,
      );
      const index = normalizeIndex(input.index, target.length);
      target.splice(index, 0, extracted);

      const nextNavigation: NavigationDocument = {
        schemaVersion: 1,
        items: tree,
      };

      await this.projects.writeNavigation(projectSlug, nextNavigation);
      await touchProject(this.projects, projectSlug);

      this.logger.debug(
        {
          projectSlug,
          pageId: input.pageId,
          parentId: input.parentId,
          index,
        },
        "Moved page",
      );

      return {
        navigation: sanitizeStoredNavigation(nextNavigation),
        items: withPageNodes(nextNavigation.items),
      };
    });
  }
}

export function sanitizeTitle(value: string): string {
  const title = value.trim();
  if (title.length === 0) {
    throw new AppError(400, "INVALID_TITLE", "Title is required");
  }
  return title;
}

function normalizeIndex(index: number | undefined, length: number): number {
  if (index === undefined || index < 0 || index > length) {
    return length;
  }
  return index;
}

async function touchProject(
  projects: ProjectStore,
  projectSlug: string,
): Promise<void> {
  const project = await projects.readProject(projectSlug);
  project.updatedAt = nowIso();
  await projects.updateProject(project);
}
