import type {
  BlockContent,
  Paragraph,
  PhrasingContent,
  Root as MdastRoot,
  Text,
} from "mdast";

export const TITLE_MARKER = "%% title";
export const DESCRIPTION_OPEN = "%% description";
export const DESCRIPTION_CLOSE = "%% /description";

function paragraphPlainText(node: Paragraph): string {
  return node.children
    .map((child) => (child.type === "text" ? child.value : ""))
    .join("")
    .trim();
}

function isMarkerParagraph(node: BlockContent, marker: string): boolean {
  return node.type === "paragraph" && paragraphPlainText(node) === marker;
}

function withClass(
  node: BlockContent,
  className: string,
): BlockContent {
  if (node.type !== "paragraph" && node.type !== "blockquote") {
    return node;
  }
  const data = (node.data ?? {}) as {
    hProperties?: { className?: string | string[]; [key: string]: unknown };
  };
  const existing = data.hProperties ?? {};
  const prev = existing.className;
  const prevList = Array.isArray(prev)
    ? prev
    : typeof prev === "string" && prev.length > 0
      ? prev.split(/\s+/u)
      : [];
  node.data = {
    ...data,
    hProperties: {
      ...existing,
      className: [...prevList, className],
    },
  };
  return node;
}

/**
 * Strip `%% title` / `%% description` markers and tag caption paragraphs
 * so Preview/Viewer can style them without inventing new Markdown syntax.
 */
export function applyCodeCaptions(tree: MdastRoot): void {
  const children = tree.children as BlockContent[];
  const next: BlockContent[] = [];
  let index = 0;

  while (index < children.length) {
    const node = children[index];
    if (node === undefined) {
      break;
    }

    if (isMarkerParagraph(node, TITLE_MARKER)) {
      index += 1;
      while (index < children.length) {
        const body = children[index];
        if (body === undefined) {
          break;
        }
        if (body.type === "code") {
          break;
        }
        if (
          isMarkerParagraph(body, DESCRIPTION_OPEN) ||
          isMarkerParagraph(body, DESCRIPTION_CLOSE) ||
          isMarkerParagraph(body, TITLE_MARKER)
        ) {
          break;
        }
        next.push(withClass(body, "ld-code-title"));
        index += 1;
      }
      continue;
    }

    if (isMarkerParagraph(node, DESCRIPTION_OPEN)) {
      index += 1;
      while (index < children.length) {
        const body = children[index];
        if (body === undefined) {
          break;
        }
        if (isMarkerParagraph(body, DESCRIPTION_CLOSE)) {
          index += 1;
          break;
        }
        if (isMarkerParagraph(body, TITLE_MARKER) || body.type === "code") {
          break;
        }
        next.push(withClass(body, "ld-code-desc"));
        index += 1;
      }
      continue;
    }

    if (isMarkerParagraph(node, DESCRIPTION_CLOSE)) {
      index += 1;
      continue;
    }

    next.push(node);
    index += 1;
  }

  tree.children = next;
}

/** Test helper: plain-text paragraph node. */
export function textParagraph(value: string): Paragraph {
  const text: Text = { type: "text", value };
  const children: PhrasingContent[] = [text];
  return { type: "paragraph", children };
}
