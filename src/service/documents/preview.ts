import type { FastifyBaseLogger } from "fastify";

import {
  compileMarkdown,
  MarkdownCompileError,
  type CompiledDocument,
} from "../markdown/index.js";
import { findPageById, flattenPages } from "../navigation/layout.js";
import type { ProjectStore } from "../projects/store.js";
import {
  AppError,
  assertNotSymlink,
  joinProjectRelativePath,
  pathExists,
} from "../storage/fs.js";

export interface PreviewDocumentInput {
  pageId: string;
  source: string;
}

export class PreviewService {
  constructor(
    private readonly projects: ProjectStore,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async previewDocument(
    projectSlug: string,
    input: PreviewDocumentInput,
  ): Promise<CompiledDocument> {
    const started = Date.now();
    const navigation = await this.projects.readNavigation(projectSlug);
    const page = findPageById(navigation.items, input.pageId);
    if (page === undefined) {
      throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
    }

    const pages = flattenPages(navigation.items).map((entry) => ({
      id: entry.id,
      file: entry.file,
    }));

    try {
      const compiled = await compileMarkdown(input.source, {
        context: {
          projectSlug,
          pageId: page.id,
          fileName: page.file,
          pages,
          resolvePageUrl: ({ pageId, query, fragment }) => {
            const path = `/projects/${encodeURIComponent(projectSlug)}/pages/${encodeURIComponent(pageId)}`;
            const suffix = `${query.length === 0 ? "" : `?${query}`}${fragment.length === 0 ? "" : `#${fragment}`}`;
            return `${path}${suffix}`;
          },
          resolveAssetUrl: async (fileName) =>
            this.resolveAssetUrl(projectSlug, fileName),
        },
      });

      this.logger.debug(
        {
          projectSlug,
          pageId: page.id,
          durationMs: Date.now() - started,
          sourceBytes: Buffer.byteLength(input.source, "utf8"),
          diagnosticsCount: compiled.diagnostics.length,
        },
        "Markdown compilation completed",
      );

      return compiled;
    } catch (error) {
      if (error instanceof MarkdownCompileError) {
        throw new AppError(error.statusCode, error.code, error.message);
      }
      throw error;
    }
  }

  private async resolveAssetUrl(
    projectSlug: string,
    fileName: string,
  ): Promise<string | undefined> {
    try {
      const relative = joinProjectRelativePath("assets", "images", fileName);
      const absolute = await this.projects.resolveProjectPath(
        projectSlug,
        relative,
      );
      if (!(await pathExists(absolute))) {
        return undefined;
      }
      await assertNotSymlink(absolute);
      return `/api/v1/projects/${encodeURIComponent(projectSlug)}/assets/${encodeURIComponent(fileName)}/file`;
    } catch {
      return undefined;
    }
  }
}
