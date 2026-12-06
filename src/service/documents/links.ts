import { dirname, posix } from "node:path";

const EXTERNAL_SCHEME_PATTERN = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

export function splitUrlParts(url: string): {
  pathPart: string;
  suffix: string;
} {
  const hashIndex = url.indexOf("#");
  const queryIndex = url.indexOf("?");
  let cut = url.length;

  if (hashIndex >= 0) {
    cut = Math.min(cut, hashIndex);
  }
  if (queryIndex >= 0) {
    cut = Math.min(cut, queryIndex);
  }

  return {
    pathPart: url.slice(0, cut),
    suffix: url.slice(cut),
  };
}

export function normalizeProjectPath(path: string): string {
  return posix.normalize(path).replace(/^\.\//, "");
}

export function normalizeRelativeLink(path: string): string {
  if (path.length === 0) {
    return ".";
  }

  return path.startsWith(".") ? path : `./${path}`;
}

export function contentRelativeAssetLink(fileName: string): string {
  return `../assets/images/${fileName}`;
}

export function contentRelativePageLink(
  fileName: string,
  fragment = "",
): string {
  return `${fileName}${fragment}`;
}

export function resolveLinkFromContentFile(
  documentFileRelativePath: string,
  url: string,
): string | undefined {
  const trimmed = url.trim();
  if (trimmed.length === 0 || EXTERNAL_SCHEME_PATTERN.test(trimmed)) {
    return undefined;
  }

  const { pathPart } = splitUrlParts(trimmed);
  if (pathPart.length === 0 || pathPart.startsWith("#")) {
    return undefined;
  }

  return normalizeProjectPath(
    posix.join(dirname(documentFileRelativePath), pathPart),
  );
}

export function remapRelativeDocumentLinks(
  content: string,
  fileMap: Map<string, string>,
): string {
  if (fileMap.size === 0) {
    return content;
  }

  return transformMarkdownLinks(content, (url) => {
    const trimmed = url.trim();
    if (trimmed.length === 0 || EXTERNAL_SCHEME_PATTERN.test(trimmed)) {
      return url;
    }

    const { pathPart, suffix } = splitUrlParts(trimmed);
    if (pathPart.length === 0 || pathPart.startsWith("#")) {
      return url;
    }

    const basename = posix.basename(pathPart);
    const mapped = fileMap.get(basename);
    if (mapped === undefined) {
      return url;
    }

    return `${mapped}${suffix}`;
  });
}

export function markdownContainsRelativeTarget(
  content: string,
  documentRelativePath: string,
  targetRelativePath: string,
): boolean {
  let found = false;
  const normalizedTarget = normalizeProjectPath(targetRelativePath);

  transformMarkdownLinks(content, (url) => {
    const resolved = resolveLinkFromContentFile(documentRelativePath, url);
    if (resolved === normalizedTarget) {
      found = true;
    }
    return url;
  });

  return found;
}

export function markdownContainsFileLink(
  content: string,
  documentRelativePath: string,
  targetFiles: Set<string>,
): boolean {
  let found = false;
  const targets = new Set(
    [...targetFiles].map((file) =>
      normalizeProjectPath(
        file.startsWith("content/") ? file : `content/${file}`,
      ),
    ),
  );

  transformMarkdownLinks(content, (url) => {
    const resolved = resolveLinkFromContentFile(documentRelativePath, url);
    if (resolved !== undefined && targets.has(resolved)) {
      found = true;
    }
    return url;
  });

  return found;
}

export function transformMarkdownLinks(
  content: string,
  rewriteUrl: (url: string) => string,
): string {
  let result = "";
  let index = 0;

  while (index < content.length) {
    if (content.startsWith("```", index) || content.startsWith("~~~", index)) {
      const fence = content.slice(index, index + 3);
      const fenceEnd = content.indexOf(`\n${fence}`, index + 3);
      if (fenceEnd === -1) {
        result += content.slice(index);
        break;
      }

      const closing = fenceEnd + 1 + fence.length;
      result += content.slice(index, closing);
      index = closing;
      continue;
    }

    if (content[index] === "`") {
      const closing = content.indexOf("`", index + 1);
      if (closing === -1) {
        result += content.slice(index);
        break;
      }

      result += content.slice(index, closing + 1);
      index = closing + 1;
      continue;
    }

    if (content.startsWith("<", index)) {
      const closing = content.indexOf(">", index + 1);
      if (closing !== -1) {
        const candidate = content.slice(index, closing + 1);
        if (!candidate.includes("\n")) {
          result += candidate;
          index = closing + 1;
          continue;
        }
      }
    }

    const referenceDefinition = matchReferenceDefinition(content, index);
    if (referenceDefinition !== undefined) {
      const rewritten = rewriteUrl(referenceDefinition.url);
      result +=
        content.slice(index, referenceDefinition.urlStart) +
        rewritten +
        content.slice(referenceDefinition.urlEnd, referenceDefinition.end);
      index = referenceDefinition.end;
      continue;
    }

    const imagePrefix = content.startsWith("![", index);
    const linkStart = imagePrefix ? index + 1 : index;
    if (content[linkStart] === "[") {
      const inlineLink = matchInlineLink(content, linkStart);
      if (inlineLink !== undefined) {
        if (imagePrefix) {
          result += "!";
        }
        const rewritten = rewriteUrl(inlineLink.url);
        result +=
          content.slice(linkStart, inlineLink.urlStart) +
          rewritten +
          content.slice(inlineLink.urlEnd, inlineLink.end);
        index = inlineLink.end;
        continue;
      }
    }

    const character = content[index];
    if (character === undefined) {
      break;
    }
    result += character;
    index += 1;
  }

  return result;
}

function matchInlineLink(
  content: string,
  index: number,
): { url: string; urlStart: number; urlEnd: number; end: number } | undefined {
  if (content[index] !== "[") {
    return undefined;
  }

  const labelEnd = findClosingBracket(content, index + 1, "[", "]");
  if (labelEnd === -1 || content[labelEnd + 1] !== "(") {
    return undefined;
  }

  let cursor = labelEnd + 2;
  while (content[cursor] === " " || content[cursor] === "\t") {
    cursor += 1;
  }

  if (content[cursor] === "<") {
    const destinationEnd = content.indexOf(">", cursor + 1);
    if (destinationEnd === -1) {
      return undefined;
    }

    const url = content.slice(cursor + 1, destinationEnd);
    let end = destinationEnd + 1;
    while (content[end] === " " || content[end] === "\t") {
      end += 1;
    }
    const titleQuote = content[end];
    if (titleQuote === '"' || titleQuote === "'") {
      const titleEnd = content.indexOf(titleQuote, end + 1);
      if (titleEnd === -1) {
        return undefined;
      }
      end = titleEnd + 1;
    }
    while (content[end] === " " || content[end] === "\t") {
      end += 1;
    }
    if (content[end] !== ")") {
      return undefined;
    }

    return {
      url,
      urlStart: cursor + 1,
      urlEnd: destinationEnd,
      end: end + 1,
    };
  }

  const urlStart = cursor;
  while (
    cursor < content.length &&
    content[cursor] !== ")" &&
    content[cursor] !== " " &&
    content[cursor] !== "\t" &&
    content[cursor] !== "\n"
  ) {
    cursor += 1;
  }

  const urlEnd = cursor;
  const url = content.slice(urlStart, urlEnd);
  while (content[cursor] === " " || content[cursor] === "\t") {
    cursor += 1;
  }
  const titleQuote = content[cursor];
  if (titleQuote === '"' || titleQuote === "'") {
    const titleEnd = content.indexOf(titleQuote, cursor + 1);
    if (titleEnd === -1) {
      return undefined;
    }
    cursor = titleEnd + 1;
  }
  while (content[cursor] === " " || content[cursor] === "\t") {
    cursor += 1;
  }
  if (content[cursor] !== ")") {
    return undefined;
  }

  return {
    url,
    urlStart,
    urlEnd,
    end: cursor + 1,
  };
}

function matchReferenceDefinition(
  content: string,
  index: number,
): { url: string; urlStart: number; urlEnd: number; end: number } | undefined {
  if (index !== 0 && content[index - 1] !== "\n") {
    return undefined;
  }

  if (content[index] !== "[") {
    return undefined;
  }

  const labelEnd = findClosingBracket(content, index + 1, "[", "]");
  if (labelEnd === -1 || content[labelEnd + 1] !== ":") {
    return undefined;
  }

  let cursor = labelEnd + 2;
  while (content[cursor] === " " || content[cursor] === "\t") {
    cursor += 1;
  }

  const urlStart = cursor;
  while (
    cursor < content.length &&
    content[cursor] !== " " &&
    content[cursor] !== "\t" &&
    content[cursor] !== "\n"
  ) {
    cursor += 1;
  }

  if (cursor === urlStart) {
    return undefined;
  }

  return {
    url: content.slice(urlStart, cursor),
    urlStart,
    urlEnd: cursor,
    end: cursor,
  };
}

function findClosingBracket(
  content: string,
  start: number,
  open: string,
  close: string,
): number {
  let depth = 1;
  for (let index = start; index < content.length; index += 1) {
    const character = content[index];
    if (character === "\\") {
      index += 1;
      continue;
    }
    if (character === open) {
      depth += 1;
    } else if (character === close) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }

  return -1;
}
