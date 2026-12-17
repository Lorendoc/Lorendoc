/**
 * Lorendoc Obsidian-style image size suffix in alt text:
 * - `caption|200` → width 200
 * - `caption|200x100` → width 200, height 100
 * - `caption|0x200` / `caption|x200` → height 200 only
 */
const SIZE_SUFFIX_PATTERN = /^(.*)\|(\d*)(?:x(\d+))?$/u;

/** Crepe ratio form: `0.75` or `caption|0.75` with exactly two decimals. */
const CREPE_WHOLE_RATIO = /^\d+\.\d{2}$/;
const CREPE_SUFFIX_RATIO = /^(.*)\|(\d+\.\d{2})$/;

export interface LorendocImageSize {
  alt: string;
  width: number | null;
  height: number | null;
}

export function parseLorendocImageAlt(raw: string): LorendocImageSize {
  const crepeWhole = CREPE_WHOLE_RATIO.exec(raw);
  if (crepeWhole !== null) {
    return { alt: "", width: null, height: null };
  }

  const crepeSuffix = CREPE_SUFFIX_RATIO.exec(raw);
  if (crepeSuffix !== null) {
    return { alt: crepeSuffix[1] ?? "", width: null, height: null };
  }

  const match = SIZE_SUFFIX_PATTERN.exec(raw);
  if (match === null) {
    return { alt: raw, width: null, height: null };
  }

  const rawCaption = match[1] ?? "";
  const widthPart = match[2];
  const heightPart = match[3];
  const hasExplicitHeight = heightPart !== undefined;
  const widthValue =
    widthPart !== undefined && widthPart.length > 0 ? Number(widthPart) : 0;
  const heightValue =
    heightPart !== undefined && heightPart.length > 0
      ? Number(heightPart)
      : undefined;

  if (!hasExplicitHeight) {
    if (widthPart === undefined || widthPart.length === 0 || widthValue <= 0) {
      return { alt: raw, width: null, height: null };
    }
    return {
      alt: rawCaption.trimEnd(),
      width: widthValue,
      height: null,
    };
  }

  if (heightValue === undefined || heightValue <= 0) {
    return { alt: raw, width: null, height: null };
  }

  if (widthValue > 0) {
    return {
      alt: rawCaption.trimEnd(),
      width: widthValue,
      height: heightValue,
    };
  }

  return {
    alt: rawCaption.trimEnd(),
    width: null,
    height: heightValue,
  };
}

export function serializeLorendocImageAlt(input: {
  alt: string | null | undefined;
  width: number | null | undefined;
  height: number | null | undefined;
}): string {
  const alt = (input.alt ?? "").trimEnd();
  const width =
    typeof input.width === "number" && input.width > 0 ? input.width : null;
  const height =
    typeof input.height === "number" && input.height > 0 ? input.height : null;

  if (width === null && height === null) {
    return alt;
  }

  if (width !== null && height !== null) {
    return `${alt}|${String(width)}x${String(height)}`;
  }

  if (width !== null) {
    return `${alt}|${String(width)}`;
  }

  return `${alt}|x${String(height)}`;
}

export function isProjectAssetMarkdownPath(src: string): boolean {
  return /(?:^|\/)assets\/images\/[^/?#]+$/u.test(src.replace(/^\.\//u, ""));
}

export function assetFileNameFromMarkdownPath(src: string): string | null {
  const cleaned = src.split("?")[0]?.split("#")[0] ?? src;
  const match = /(?:^|\/)assets\/images\/([^/]+)$/u.exec(
    cleaned.replace(/^\.\//u, ""),
  );
  return match?.[1] ?? null;
}
