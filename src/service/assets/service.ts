import { randomUUID } from "node:crypto";
import { extname } from "node:path";

import type { FastifyBaseLogger } from "fastify";

import type { DocumentService } from "../documents/service.js";
import {
  contentRelativeAssetLink,
  markdownContainsRelativeTarget,
} from "../documents/links.js";
import { flattenPages, buildPagePaths } from "../navigation/layout.js";
import type { ProjectStore } from "../projects/store.js";
import {
  AppError,
  getFileSize,
  joinProjectRelativePath,
  listFiles,
  nowIso,
  pathExists,
  readUtf8File,
  removeFileIfExists,
  uniqueFileName,
  withProjectLock,
  writeFileAtomic,
} from "../storage/fs.js";
import { isIconImage } from "./icon.js";

const IMAGE_SIGNATURES = [
  { kind: "image/x-icon", extension: ".ico", matches: isIconImage },
  {
    kind: "image/png",
    extension: ".png",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    },
  },
  {
    kind: "image/jpeg",
    extension: ".jpg",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      );
    },
  },
  {
    kind: "image/webp",
    extension: ".webp",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 12 &&
        String.fromCharCode(...buffer.slice(0, 4)) === "RIFF" &&
        String.fromCharCode(...buffer.slice(8, 12)) === "WEBP"
      );
    },
  },
  {
    kind: "image/gif",
    extension: ".gif",
    matches(buffer: Uint8Array): boolean {
      return (
        buffer.length >= 6 &&
        (String.fromCharCode(...buffer.slice(0, 6)) === "GIF87a" ||
          String.fromCharCode(...buffer.slice(0, 6)) === "GIF89a")
      );
    },
  },
];

export interface AssetSummary {
  id: string;
  name: string;
  file: string;
  size: number;
  mediaType: string;
  createdAt: string;
  usedBy?: Array<{ id: string; title: string }>;
}

export interface UploadAssetInput {
  fileName: string;
  content: Uint8Array;
  documentId?: string;
}

export interface DeleteAssetResult {
  usedBy: Array<{ id: string; title: string }>;
}

export class AssetService {
  constructor(
    private readonly projects: ProjectStore,
    private readonly documents: DocumentService,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async listAssets(projectId: string): Promise<AssetSummary[]> {
    const navigation = await this.projects.readNavigation(projectId);
    const paths = this.projects.getPaths(projectId);
    const fileNames = await listFiles(paths.imagesRoot);
    const pages = flattenPages(navigation.items);
    const pagePaths = buildPagePaths(navigation.items);

    return Promise.all(
      fileNames.map(async (fileName) => {
        const file = joinProjectRelativePath("assets", "images", fileName);
        const absolutePath = await this.projects.resolveProjectPath(
          projectId,
          file,
        );
        const size = await getFileSize(absolutePath);
        return {
          id: fileName,
          name: fileName,
          file,
          size,
          mediaType: detectImageTypeFromExtension(fileName),
          createdAt: nowIso(),
          usedBy: await this.findAssetUsage(projectId, file, pages, pagePaths),
        };
      }),
    );
  }

  async uploadAsset(
    projectId: string,
    input: UploadAssetInput,
  ): Promise<{
    asset: AssetSummary;
    markdown?: string;
  }> {
    const type = detectImageType(input.content);
    if (type === undefined) {
      throw new AppError(
        400,
        "UNSUPPORTED_ASSET_TYPE",
        "Unsupported image format",
      );
    }

    const baseName = sanitizeAssetName(input.fileName, type.extension);
    const paths = this.projects.getPaths(projectId);

    return withProjectLock(projectId, async () => {
      const existing = new Set(await listFiles(paths.imagesRoot));
      const fileName = uniqueFileName(baseName, type.extension, existing);
      const file = joinProjectRelativePath("assets", "images", fileName);
      const absolutePath = await this.projects.resolveProjectPath(
        projectId,
        file,
      );
      await writeFileAtomic(absolutePath, input.content);

      const asset: AssetSummary = {
        id: fileName,
        name: fileName,
        file,
        size: input.content.byteLength,
        mediaType: type.kind,
        createdAt: nowIso(),
      };

      this.logger.debug(
        { projectSlug: projectId, assetId: asset.id },
        "Uploaded asset",
      );

      const markdown =
        input.documentId === undefined
          ? undefined
          : `![](${contentRelativeAssetLink(fileName)})`;

      return markdown === undefined ? { asset } : { asset, markdown };
    });
  }

  async deleteAsset(
    projectId: string,
    assetId: string,
    force: boolean,
  ): Promise<DeleteAssetResult> {
    return withProjectLock(projectId, async () => {
      const assetFile = joinProjectRelativePath("assets", "images", assetId);
      const navigation = await this.projects.readNavigation(projectId);
      const pages = flattenPages(navigation.items);
      const pagePaths = buildPagePaths(navigation.items);
      const usedBy = await this.findAssetUsage(
        projectId,
        assetFile,
        pages,
        pagePaths,
      );

      if (usedBy.length > 0 && !force) {
        throw new AppError(
          409,
          "ASSET_IN_USE",
          "Asset is referenced by documents",
          { usedBy },
        );
      }

      const absolutePath = await this.projects.resolveProjectPath(
        projectId,
        assetFile,
      );
      if (!(await pathExists(absolutePath))) {
        throw new AppError(404, "ASSET_NOT_FOUND", "Asset not found");
      }

      await removeFileIfExists(absolutePath);
      this.logger.debug({ projectId, assetId }, "Deleted asset");
      return { usedBy };
    });
  }

  async getAsset(
    projectId: string,
    assetId: string,
  ): Promise<{
    path: string;
    mediaType: string;
  }> {
    const assetFile = joinProjectRelativePath("assets", "images", assetId);
    const path = await this.projects.resolveProjectPath(projectId, assetFile);
    if (!(await pathExists(path))) {
      throw new AppError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    return {
      path,
      mediaType: detectImageTypeFromExtension(assetId),
    };
  }

  private async findAssetUsage(
    projectId: string,
    assetFile: string,
    pages: Array<{ id: string; title: string }>,
    pagePaths: Map<string, string>,
  ): Promise<Array<{ id: string; title: string }>> {
    const usage: Array<{ id: string; title: string }> = [];

    for (const page of pages) {
      const relative = pagePaths.get(page.id);
      if (relative === undefined) {
        continue;
      }
      const absolute = await this.projects.resolveProjectPath(
        projectId,
        relative,
      );
      if (!(await pathExists(absolute))) {
        continue;
      }
      const content = await readUtf8File(absolute);
      if (markdownContainsRelativeTarget(content, relative, assetFile)) {
        usage.push({ id: page.id, title: page.title });
      }
    }

    return usage;
  }
}

function detectImageType(
  content: Uint8Array,
): { kind: string; extension: string } | undefined {
  return IMAGE_SIGNATURES.find((entry) => entry.matches(content));
}

function detectImageTypeFromExtension(fileName: string): string {
  const extension = extname(fileName).toLowerCase();
  return (
    IMAGE_SIGNATURES.find((entry) => entry.extension === extension)?.kind ??
    "application/octet-stream"
  );
}

function sanitizeAssetName(
  fileName: string,
  fallbackExtension: string,
): string {
  const cleaned = fileName
    .trim()
    .replaceAll("\\", "/")
    .split("/")
    .at(-1)
    ?.replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (cleaned === undefined || cleaned.length === 0) {
    return `image-${randomUUID().slice(0, 8)}`;
  }

  const extension = extname(cleaned).toLowerCase();
  if (extension.length === 0) {
    return cleaned;
  }

  if (!IMAGE_SIGNATURES.some((entry) => entry.extension === extension)) {
    return `${cleaned.replace(new RegExp(`${extension}$`), "")}${fallbackExtension}`;
  }

  return cleaned.replace(new RegExp(`${extension}$`), "");
}
