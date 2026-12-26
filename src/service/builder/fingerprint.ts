import type { Appearance } from "../projects/appearance.js";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import type { Page } from "../navigation/types.js";
import type { BuildSnapshot, BuildSnapshotPage } from "./types.js";

function canonicalPages(pages: Page[]): unknown[] {
  return pages.map((page) => {
    const entry: Record<string, unknown> = {
      id: page.id,
      title: page.title,
      slug: page.slug,
      file: page.file,
    };
    if (page.children !== undefined && page.children.length > 0) {
      entry.children = canonicalPages(page.children);
    }
    return entry;
  });
}

function flattenSnapshotPages(
  pages: BuildSnapshotPage[],
): Array<{ file: string; source: string }> {
  const result: Array<{ file: string; source: string }> = [];
  for (const page of pages) {
    result.push({ file: page.file, source: page.source });
    if (page.children !== undefined) {
      result.push(...flattenSnapshotPages(page.children));
    }
  }
  return result;
}

/**
 * Deterministic fingerprint of build-relevant project source data.
 * Excludes timestamps, UI preferences, builds, reports, and temp files.
 */
export function computeSourceFingerprint(input: {
  appearance?: Appearance | undefined;
  projectTitle: string;
  pages: Page[];
  markdownFiles: Array<{ file: string; content: string | Buffer }>;
  assets: Array<{ relativePath: string; content: Buffer }>;
}): string {
  const hash = createHash("sha256");
  hash.update("lorendoc-source-v1\n");
  hash.update(`title:${input.projectTitle}\n`);
  if (input.appearance && Object.keys(input.appearance).length) {
    const settings = Object.entries(input.appearance).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    hash.update(`appearance:${JSON.stringify(settings)}\n`);
  }
  hash.update(`navigation:${JSON.stringify(canonicalPages(input.pages))}\n`);

  const markdown = [...input.markdownFiles].sort((a, b) =>
    a.file.localeCompare(b.file),
  );
  for (const file of markdown) {
    hash.update(`md:${file.file}\n`);
    hash.update(file.content);
    hash.update("\n");
  }

  const assets = [...input.assets].sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath),
  );
  for (const asset of assets) {
    hash.update(`asset:${asset.relativePath}\n`);
    hash.update(asset.content);
    hash.update("\n");
  }

  return hash.digest("hex");
}

export async function fingerprintFromSnapshot(
  snapshot: BuildSnapshot,
): Promise<string> {
  const markdownFiles = flattenSnapshotPages(snapshot.pages).map((page) => ({
    file: page.file,
    content: page.source,
  }));

  const assets: Array<{ relativePath: string; content: Buffer }> = [];
  for (const asset of snapshot.assets) {
    const content = await readFile(asset.absolutePath);
    assets.push({ relativePath: asset.relativePath, content });
  }

  return computeSourceFingerprint({
    projectTitle: snapshot.projectTitle,
    appearance: snapshot.appearance,
    pages: snapshotPagesToPages(snapshot.pages),
    markdownFiles,
    assets,
  });
}

function snapshotPagesToPages(pages: BuildSnapshotPage[]): Page[] {
  return pages.map((page) => {
    const item: Page = {
      id: page.id,
      title: page.title,
      slug: page.slug,
      file: page.file,
    };
    if (page.children !== undefined && page.children.length > 0) {
      item.children = snapshotPagesToPages(page.children);
    }
    return item;
  });
}
