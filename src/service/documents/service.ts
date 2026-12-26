import { rm } from "node:fs/promises";

import type { FastifyBaseLogger } from "fastify";

import {
  AppError,
  createRevision,
  nowIso,
  pathExists,
  readUtf8File,
  slugify,
  uniqueFileName,
  uniqueName,
  withProjectLock,
  writeFileAtomic,
} from "../storage/fs.js";
import { requireRevision, revisionOf } from "../storage/revision.js";
import { createUniqueShortId } from "../storage/ids.js";
import type { ProjectStore } from "../projects/store.js";
import type { Page, PageNode } from "../navigation/types.js";
import {
  assertDepthAllowed,
  buildPagePaths,
  clonePages,
  collectPageFiles,
  collectPageIds,
  contentFileRelativePath,
  countDescendants,
  extractPage,
  findPageById,
  findPageLocation,
  flattenPages,
  getChildrenForParent,
  pageDepth,
  subtreeHeight,
} from "../navigation/layout.js";
import { sanitizeTitle } from "../navigation/service.js";
import {
  markdownContainsFileLink,
  remapRelativeDocumentLinks,
} from "./links.js";

export interface CreateDocumentInput {
  parentId: string | null;
  title: string;
  index?: number | undefined;
  baseRevision?: string | undefined;
}

export interface UpdateDocumentInput {
  content: string;
  baseRevision: string;
}

export interface PatchDocumentInput {
  title?: string | undefined;
  slug?: string | undefined;
  baseRevision?: string | undefined;
}

export interface DuplicateDocumentInput {
  parentId?: string | null;
  index?: number | undefined;
  includeChildren?: boolean;
}

export interface DocumentPayload extends PageNode {
  content: string;
  revision: string;
}

export interface DeleteDocumentResult {
  deletedIds: string[];
  referencedBy: Array<{ id: string; title: string }>;
}

export class DocumentService {
  constructor(
    private readonly projects: ProjectStore,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async createDocument(
    projectSlug: string,
    input: CreateDocumentInput,
  ): Promise<DocumentPayload> {
    return withProjectLock(projectSlug, async () => {
      const navigation = await this.projects.readNavigation(projectSlug);
      requireRevision(revisionOf(navigation), input.baseRevision);
      const title = sanitizeTitle(input.title);
      const pages = flattenPages(navigation.items);
      const baseName = slugify(title);
      const slug = uniqueName(
        baseName,
        new Set(pages.map((page) => page.slug)),
      );
      const usedIds = collectPageIds(navigation.items);
      const usedFiles = collectPageFiles(navigation.items);
      const documentId = await createUniqueShortId((candidate) =>
        usedIds.has(candidate),
      );
      const file = uniqueFileName(baseName, ".md", usedFiles);

      const tree = clonePages(navigation.items);
      const siblings = getChildrenForParent(
        { schemaVersion: 1, items: tree },
        input.parentId,
      );

      if (input.parentId !== null) {
        const parentDepth = pageDepth(tree, input.parentId);
        if (parentDepth === undefined) {
          throw new AppError(404, "PAGE_NOT_FOUND", "Parent page not found");
        }
        assertDepthAllowed(parentDepth + 1);
      } else {
        assertDepthAllowed(1);
      }

      const index = normalizeIndex(input.index, siblings.length);
      const page: Page = {
        id: documentId,
        title,
        slug,
        file,
      };
      siblings.splice(index, 0, page);

      const fileRelative = contentFileRelativePath(file);
      const absolutePath = await this.projects.resolveProjectPath(
        projectSlug,
        fileRelative,
      );
      const content = `# ${title}\n`;
      await writeFileAtomic(absolutePath, content);

      await this.projects.writeNavigation(projectSlug, {
        schemaVersion: 1,
        items: tree,
      });
      await touchProject(this.projects, projectSlug);

      this.logger.debug(
        { projectSlug, documentId, parentId: input.parentId, file },
        "Created document",
      );

      return {
        ...page,
        content,
        revision: createRevision(content),
      };
    });
  }

  async getDocument(
    projectSlug: string,
    documentId: string,
  ): Promise<DocumentPayload> {
    const page = await this.getPage(projectSlug, documentId);
    const filePath = await this.projects.resolveProjectPath(
      projectSlug,
      contentFileRelativePath(page.file),
    );
    const content = await readUtf8File(filePath);

    return {
      ...page,
      content,
      revision: createRevision(content),
    };
  }

  async updateDocument(
    projectSlug: string,
    documentId: string,
    input: UpdateDocumentInput,
  ): Promise<DocumentPayload> {
    return withProjectLock(projectSlug, async () => {
      const page = await this.getPage(projectSlug, documentId);
      const filePath = await this.projects.resolveProjectPath(
        projectSlug,
        contentFileRelativePath(page.file),
      );
      const currentContent = await readUtf8File(filePath);
      const currentRevision = createRevision(currentContent);

      if (currentRevision !== input.baseRevision) {
        throw new AppError(
          409,
          "REVISION_CONFLICT",
          "Document revision conflict",
          { currentRevision },
        );
      }

      await writeFileAtomic(filePath, input.content);
      await touchProject(this.projects, projectSlug);
      this.logger.debug({ projectSlug, documentId }, "Saved document");

      return {
        ...page,
        content: input.content,
        revision: createRevision(input.content),
      };
    });
  }

  async patchDocument(
    projectSlug: string,
    documentId: string,
    input: PatchDocumentInput,
  ): Promise<PageNode> {
    return withProjectLock(projectSlug, async () => {
      const navigation = await this.projects.readNavigation(projectSlug);
      requireRevision(revisionOf(navigation), input.baseRevision);
      const page = findPageById(navigation.items, documentId);
      if (page === undefined) {
        throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
      }

      if (input.title !== undefined) {
        page.title = sanitizeTitle(input.title);
      }

      if (input.slug !== undefined) {
        const candidateSlug = slugify(input.slug);
        const existing = new Set(
          flattenPages(navigation.items)
            .filter((node) => node.id !== page.id)
            .map((node) => node.slug),
        );
        if (existing.has(candidateSlug)) {
          throw new AppError(
            409,
            "SLUG_CONFLICT",
            "Document slug already exists",
          );
        }
        page.slug = candidateSlug;
      }

      await this.projects.writeNavigation(projectSlug, navigation);
      await touchProject(this.projects, projectSlug);
      return { ...page };
    });
  }

  async findInboundFileReferences(
    projectSlug: string,
    targetFiles: Set<string>,
  ): Promise<Array<{ id: string; title: string }>> {
    const navigation = await this.projects.readNavigation(projectSlug);
    const paths = buildPagePaths(navigation.items);
    const references: Array<{ id: string; title: string }> = [];

    for (const page of flattenPages(navigation.items)) {
      if (targetFiles.has(page.file)) {
        continue;
      }
      const relative = paths.get(page.id);
      if (relative === undefined) {
        continue;
      }
      const absolute = await this.projects.resolveProjectPath(
        projectSlug,
        relative,
      );
      if (!(await pathExists(absolute))) {
        continue;
      }
      const content = await readUtf8File(absolute);
      if (markdownContainsFileLink(content, relative, targetFiles)) {
        references.push({ id: page.id, title: page.title });
      }
    }

    return references;
  }

  async deleteDocument(
    projectSlug: string,
    documentId: string,
    precondition?: { baseRevision: string; navigationRevision: string },
  ): Promise<DeleteDocumentResult> {
    return withProjectLock(projectSlug, async () => {
      const navigation = await this.projects.readNavigation(projectSlug);
      const tree = clonePages(navigation.items);
      const target = findPageById(tree, documentId);
      if (target === undefined) {
        throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
      }

      if (precondition !== undefined) {
        requireRevision(
          revisionOf(navigation),
          precondition.navigationRevision,
        );
        if ((target.children?.length ?? 0) > 0) {
          throw new AppError(
            409,
            "PAGE_HAS_CHILDREN",
            "Only a leaf page can be deleted through the integration API",
          );
        }
        requireRevision(
          (await this.getDocument(projectSlug, documentId)).revision,
          precondition.baseRevision,
        );
      }

      const branch = [target, ...flattenPages(target.children ?? [])];
      const deletedIds = branch.map((page) => page.id);
      const deletedFiles = new Set(branch.map((page) => page.file));
      const referencedBy = await this.findInboundFileReferences(
        projectSlug,
        deletedFiles,
      );

      extractPage(tree, documentId);

      for (const page of branch) {
        const absolute = await this.projects.resolveProjectPath(
          projectSlug,
          contentFileRelativePath(page.file),
        );
        await rm(absolute, { force: true });
      }

      await this.projects.writeNavigation(projectSlug, {
        schemaVersion: 1,
        items: tree,
      });
      await touchProject(this.projects, projectSlug);
      this.logger.debug(
        { projectSlug, documentId, deletedCount: deletedIds.length },
        "Deleted document branch",
      );

      return {
        deletedIds,
        referencedBy,
      };
    });
  }

  async duplicateDocument(
    projectSlug: string,
    documentId: string,
    input: DuplicateDocumentInput = {},
  ): Promise<DocumentPayload> {
    return withProjectLock(projectSlug, async () => {
      const navigation = await this.projects.readNavigation(projectSlug);
      const source = findPageById(navigation.items, documentId);
      if (source === undefined) {
        throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
      }

      const includeChildren = input.includeChildren === true;
      const parentId =
        input.parentId ??
        findPageLocation(navigation.items, documentId)?.parentId ??
        null;
      const tree = clonePages(navigation.items);
      const usedIds = collectPageIds(tree);
      const usedFiles = collectPageFiles(tree);
      const usedSlugs = new Set(flattenPages(tree).map((page) => page.slug));
      const idMap = new Map<string, string>();
      const fileMap = new Map<string, string>();

      const sourceBranch = includeChildren
        ? source
        : {
            id: source.id,
            title: source.title,
            slug: source.slug,
            file: source.file,
          };

      const duplicateRoot = await clonePageTree(
        sourceBranch,
        usedIds,
        usedFiles,
        usedSlugs,
        idMap,
        fileMap,
      );
      duplicateRoot.title = `${source.title} Copy`;
      duplicateRoot.slug = uniqueName(
        slugify(`${source.title}-copy`),
        usedSlugs,
      );
      usedSlugs.add(duplicateRoot.slug);

      if (parentId !== null) {
        const parentDepth = pageDepth(tree, parentId);
        if (parentDepth === undefined) {
          throw new AppError(404, "PAGE_NOT_FOUND", "Parent page not found");
        }
        assertDepthAllowed(parentDepth + subtreeHeight(duplicateRoot));
      } else {
        assertDepthAllowed(subtreeHeight(duplicateRoot));
      }

      const siblings = getChildrenForParent(
        { schemaVersion: 1, items: tree },
        parentId,
      );
      const index = normalizeIndex(input.index, siblings.length);
      siblings.splice(index, 0, duplicateRoot);

      const sourceById = new Map(
        flattenPages(navigation.items).map((page) => [page.id, page]),
      );

      for (const [oldId, newId] of idMap) {
        const sourcePage = sourceById.get(oldId);
        const targetPage = findPageById(tree, newId);
        if (sourcePage === undefined || targetPage === undefined) {
          continue;
        }
        const sourceAbsolute = await this.projects.resolveProjectPath(
          projectSlug,
          contentFileRelativePath(sourcePage.file),
        );
        const targetAbsolute = await this.projects.resolveProjectPath(
          projectSlug,
          contentFileRelativePath(targetPage.file),
        );
        let content = await readUtf8File(sourceAbsolute);
        content = remapRelativeDocumentLinks(content, fileMap);
        await writeFileAtomic(targetAbsolute, content);
      }

      await this.projects.writeNavigation(projectSlug, {
        schemaVersion: 1,
        items: tree,
      });
      await touchProject(this.projects, projectSlug);

      const content = await readUtf8File(
        await this.projects.resolveProjectPath(
          projectSlug,
          contentFileRelativePath(duplicateRoot.file),
        ),
      );

      this.logger.debug(
        {
          projectSlug,
          sourceDocumentId: documentId,
          documentId: duplicateRoot.id,
          includeChildren,
        },
        "Duplicated document",
      );

      return {
        ...duplicateRoot,
        content,
        revision: createRevision(content),
      };
    });
  }

  async previewDelete(
    projectSlug: string,
    documentId: string,
  ): Promise<{
    page: Page;
    descendantCount: number;
    referencedBy: Array<{ id: string; title: string }>;
  }> {
    const navigation = await this.projects.readNavigation(projectSlug);
    const page = findPageById(navigation.items, documentId);
    if (page === undefined) {
      throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
    }
    const branch = [page, ...flattenPages(page.children ?? [])];
    const deletedFiles = new Set(branch.map((item) => item.file));
    return {
      page,
      descendantCount: countDescendants(page),
      referencedBy: await this.findInboundFileReferences(
        projectSlug,
        deletedFiles,
      ),
    };
  }

  private async getPage(
    projectSlug: string,
    documentId: string,
  ): Promise<PageNode> {
    const navigation = await this.projects.readNavigation(projectSlug);
    const page = findPageById(navigation.items, documentId);
    if (page === undefined) {
      throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
    }

    const filePath = await this.projects.resolveProjectPath(
      projectSlug,
      contentFileRelativePath(page.file),
    );
    if (!(await pathExists(filePath))) {
      throw new AppError(
        500,
        "DOCUMENT_FILE_MISSING",
        "Document metadata points to a missing Markdown file",
      );
    }

    return { ...page };
  }
}

async function clonePageTree(
  source: Page,
  usedIds: Set<string>,
  usedFiles: Set<string>,
  usedSlugs: Set<string>,
  idMap: Map<string, string>,
  fileMap: Map<string, string>,
): Promise<Page> {
  const newId = await createUniqueShortId((candidate) =>
    usedIds.has(candidate),
  );
  usedIds.add(newId);
  idMap.set(source.id, newId);

  const baseSlug = uniqueName(slugify(source.slug || source.title), usedSlugs);
  usedSlugs.add(baseSlug);
  const file = uniqueFileName(baseSlug, ".md", usedFiles);
  usedFiles.add(file);
  fileMap.set(source.file, file);

  const clone: Page = {
    id: newId,
    title: source.title,
    slug: baseSlug,
    file,
  };

  if (source.children !== undefined && source.children.length > 0) {
    clone.children = [];
    for (const child of source.children) {
      clone.children.push(
        await clonePageTree(
          child,
          usedIds,
          usedFiles,
          usedSlugs,
          idMap,
          fileMap,
        ),
      );
    }
  }

  return clone;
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
