import { AppError, createRevision } from "../storage/fs.js";

export function revisionOf(value: unknown): string {
  return createRevision(JSON.stringify(value));
}

export function requireRevision(
  currentRevision: string,
  baseRevision?: string,
): void {
  if (baseRevision !== undefined && baseRevision !== currentRevision) {
    throw new AppError(409, "REVISION_CONFLICT", "Resource revision conflict", {
      currentRevision,
    });
  }
}
