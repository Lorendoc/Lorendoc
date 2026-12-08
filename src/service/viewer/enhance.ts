/**
 * Post-process sanitized Markdown HTML for Viewer chrome.
 * Does not re-parse Markdown or invent heading IDs.
 */

export function enhanceViewerHtml(html: string): string {
  let result = wrapCodeBlocks(html);
  result = attachHeadingAnchors(result);
  result = markMissingImages(result);
  return result;
}

function wrapCodeBlocks(html: string): string {
  const parts: string[] = [];
  let index = 0;

  while (index < html.length) {
    const start = html.indexOf("<pre", index);
    if (start === -1) {
      parts.push(html.slice(index));
      break;
    }

    parts.push(html.slice(index, start));
    const openEnd = html.indexOf(">", start);
    if (openEnd === -1) {
      parts.push(html.slice(start));
      break;
    }

    const close = findClosingTag(html, openEnd + 1, "pre");
    if (close === -1) {
      parts.push(html.slice(start));
      break;
    }

    const block = html.slice(start, close);
    const language = extractLanguage(block) ?? "text";
    const label = language === "plaintext" ? "text" : language;

    parts.push(
      `<div class="code-block" data-language="${escapeAttribute(label)}">` +
        `<div class="code-block-header">` +
        `<span class="code-block-lang">${escapeText(label)}</span>` +
        `<button type="button" class="code-copy" aria-label="Copy code">Copy</button>` +
        `</div>${block}</div>`,
    );
    index = close;
  }

  return parts.join("");
}

function attachHeadingAnchors(html: string): string {
  return html.replace(
    /<(h[1-6])(\s[^>]*\bid=["']([^"']+)["'][^>]*)>([\s\S]*?)<\/\1>/giu,
    (match, tag: string, attrs: string, id: string, inner: string) => {
      if (/\bheading-anchor\b/u.test(inner)) {
        return match;
      }

      const plainTitle = stripTags(inner).trim();
      const label =
        plainTitle.length === 0
          ? "Link to this section"
          : `Link to ${plainTitle}`;

      return (
        `<${tag}${attrs}>` +
        `<a class="heading-anchor" href="#${escapeAttribute(id)}" aria-label="${escapeAttribute(label)}">#</a>` +
        `${inner}</${tag}>`
      );
    },
  );
}

function markMissingImages(html: string): string {
  return html.replace(
    /<img\b([^>]*?)\bsrc=["']["']([^>]*)>/giu,
    (_match, before: string, after: string) =>
      `<span class="missing-asset" role="img" aria-label="Missing image"${before}${after}></span>`,
  );
}

function extractLanguage(preBlock: string): string | undefined {
  const classMatch = /\bclass=["']([^"']*)["']/iu.exec(preBlock);
  if (classMatch?.[1] === undefined) {
    const codeMatch = /<code\b[^>]*\bclass=["']([^"']*)["']/iu.exec(preBlock);
    if (codeMatch?.[1] === undefined) {
      return undefined;
    }
    return languageFromClassList(codeMatch[1]);
  }
  return languageFromClassList(classMatch[1]);
}

function languageFromClassList(classList: string): string | undefined {
  const languageClass = classList
    .split(/\s+/u)
    .find((value) => value.startsWith("language-"));
  if (languageClass === undefined) {
    return undefined;
  }
  return languageClass.slice("language-".length);
}

function findClosingTag(html: string, from: number, tag: string): number {
  const openPattern = new RegExp(`<${tag}\\b`, "giu");
  const closePattern = new RegExp(`</${tag}\\s*>`, "giu");
  let depth = 1;
  let cursor = from;

  while (cursor < html.length && depth > 0) {
    openPattern.lastIndex = cursor;
    closePattern.lastIndex = cursor;
    const nextOpen = openPattern.exec(html);
    const nextClose = closePattern.exec(html);

    if (nextClose === null) {
      return -1;
    }

    if (nextOpen !== null && nextOpen.index < nextClose.index) {
      depth += 1;
      cursor = nextOpen.index + nextOpen[0].length;
      continue;
    }

    depth -= 1;
    cursor = nextClose.index + nextClose[0].length;
    if (depth === 0) {
      return cursor;
    }
  }

  return -1;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/gu, "");
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/"/gu, "&quot;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;");
}

function escapeText(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;");
}
