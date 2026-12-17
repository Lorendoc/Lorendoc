/**
 * Safe inline Markdown subset for table cells.
 * Builds DOM nodes — never assigns untrusted HTML strings.
 */

type InlineToken =
  | { type: "text"; value: string }
  | { type: "strong" | "em" | "strike" | "code"; children: InlineToken[] }
  | { type: "link"; href: string; children: InlineToken[] }
  | { type: "image"; alt: string; src: string };

const IMAGE_PATTERN = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/u;
const LINK_PATTERN = /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/u;

function tokenize(source: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let remaining = source;
  while (remaining.length > 0) {
    const image = IMAGE_PATTERN.exec(remaining);
    const link = LINK_PATTERN.exec(remaining);
    const strong = /\*\*([^*]+)\*\*/u.exec(remaining);
    const strike = /~~([^~]+)~~/u.exec(remaining);
    const code = /`([^`]+)`/u.exec(remaining);
    const em = /(?<!\*)\*([^*]+)\*(?!\*)/u.exec(remaining);

    const candidates = [
      image ? { kind: "image" as const, match: image } : null,
      link ? { kind: "link" as const, match: link } : null,
      strong ? { kind: "strong" as const, match: strong } : null,
      strike ? { kind: "strike" as const, match: strike } : null,
      code ? { kind: "code" as const, match: code } : null,
      em ? { kind: "em" as const, match: em } : null,
    ].filter((item): item is NonNullable<typeof item> => item !== null);

    if (candidates.length === 0) {
      tokens.push({ type: "text", value: remaining });
      break;
    }

    candidates.sort((a, b) => a.match.index - b.match.index);
    const next = candidates[0];
    if (next === undefined) {
      tokens.push({ type: "text", value: remaining });
      break;
    }
    const index = next.match.index;
    if (index > 0) {
      tokens.push({ type: "text", value: remaining.slice(0, index) });
    }
    if (next.kind === "image") {
      tokens.push({
        type: "image",
        alt: next.match[1] ?? "",
        src: next.match[2] ?? "",
      });
    } else if (next.kind === "link") {
      tokens.push({
        type: "link",
        href: next.match[2] ?? "",
        children: tokenize(next.match[1] ?? ""),
      });
    } else if (next.kind === "code") {
      tokens.push({ type: "code", children: [{ type: "text", value: next.match[1] ?? "" }] });
    } else {
      tokens.push({
        type: next.kind,
        children: tokenize(next.match[1] ?? ""),
      });
    }
    remaining = remaining.slice(index + next.match[0].length);
  }
  return tokens;
}

function appendTokens(parent: HTMLElement, tokens: InlineToken[]): void {
  for (const token of tokens) {
    if (token.type === "text") {
      parent.append(document.createTextNode(token.value));
      continue;
    }
    if (token.type === "image") {
      const img = document.createElement("img");
      img.className = "cm-md-table-cell-image";
      img.alt = token.alt;
      img.src = token.src.startsWith("../assets/")
        ? token.src
        : token.src;
      img.draggable = false;
      parent.append(img);
      continue;
    }
    if (token.type === "link") {
      const a = document.createElement("a");
      a.href = token.href;
      a.className = "cm-md-table-cell-link";
      a.addEventListener("click", (event) => {
        event.preventDefault();
      });
      appendTokens(a, token.children);
      parent.append(a);
      continue;
    }
    const el = document.createElement(
      token.type === "strong"
        ? "strong"
        : token.type === "em"
          ? "em"
          : token.type === "strike"
            ? "s"
            : "code",
    );
    appendTokens(el, token.children);
    parent.append(el);
  }
}

export function renderInlineMarkdown(
  markdown: string,
  resolveImageSrc?: (src: string) => string,
): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const holder = document.createElement("span");
  appendTokens(holder, tokenize(markdown));
  if (resolveImageSrc !== undefined) {
    holder.querySelectorAll("img").forEach((img) => {
      const raw = img.getAttribute("src") ?? "";
      img.src = resolveImageSrc(raw);
    });
  }
  while (holder.firstChild !== null) {
    fragment.append(holder.firstChild);
  }
  return fragment;
}

export function wrapInlineMarkdown(
  source: string,
  from: number,
  to: number,
  before: string,
  after: string,
): string {
  const selected = source.slice(from, to);
  const inner = selected.length > 0 ? selected : "text";
  return `${source.slice(0, from)}${before}${inner}${after}${source.slice(to)}`;
}

export function cellPlainText(markdown: string): string {
  return markdown
    .replace(IMAGE_PATTERN, "$1")
    .replace(LINK_PATTERN, "$1")
    .replace(/\*\*([^*]+)\*\*/gu, "$1")
    .replace(/~~([^~]+)~~/gu, "$1")
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/gu, "$1");
}
