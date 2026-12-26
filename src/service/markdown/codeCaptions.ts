import type {
  BlockContent,
  Code,
  Paragraph,
  PhrasingContent,
  Root as MdastRoot,
  Text,
} from "mdast";
import type {
  Container,
  Fence,
} from "../../shared/markdown/extensions/index.js";
import type { Diagnostic } from "./types.js";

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

function withClass(node: BlockContent, className: string): BlockContent {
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
export function applyCodeCaptions(
  tree: Pick<MdastRoot, "children"> | Container,
  fences: ReadonlyMap<Code, Fence> = new Map(),
  diagnostics: Diagnostic[] = [],
): void {
  for (const node of tree.children) {
    if (node.type === "extension") {
      applyCodeCaptions(node, fences, diagnostics);
    }
    if (node.type === "blockquote" || node.type === "footnoteDefinition")
      applyCodeCaptions(node, fences, diagnostics);
    if (node.type === "list")
      for (const item of node.children)
        applyCodeCaptions(item, fences, diagnostics);
  }
  const children = (tree.children as BlockContent[]).flatMap(
    splitCaptionMarkers,
  );
  const next: BlockContent[] = [];
  const marked = new Set<Code>();
  const descriptions = new Set<BlockContent>();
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
          marked.add(body);
          break;
        }
        if (body.type === "extension") break;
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
        if (
          isMarkerParagraph(body, TITLE_MARKER) ||
          body.type === "code" ||
          body.type === "extension"
        ) {
          break;
        }
        descriptions.add(body);
        next.push(withClass(body, "ld-code-desc"));
        index += 1;
      }
      continue;
    }

    if (isMarkerParagraph(node, DESCRIPTION_CLOSE)) {
      index += 1;
      continue;
    }

    if (node.type === "code") {
      const title = fences.get(node)?.title;
      if (title !== undefined) {
        if (marked.has(node))
          diagnostics.push({
            code: "DUPLICATE_CODE_TITLE",
            severity: "warning",
            message:
              "The %% title caption takes precedence over the fence title.",
            ...(node.position
              ? {
                  line: node.position.start.line,
                  column: node.position.start.column,
                }
              : {}),
          });
        else next.push(withClass(textParagraph(title), "ld-code-title"));
      }
    }
    next.push(node);
    index += 1;
  }

  tree.children = next;
  if ("name" in tree && tree.name === "code-tabs")
    groupCodePanels(tree, fences, descriptions);
}

// The parser guarantees only fences and marked captions here. Normalize once
// so search text, reference resolution and HTML all see the same panels.
function groupCodePanels(
  group: Container,
  fences: ReadonlyMap<Code, Fence>,
  descriptions: Set<BlockContent>,
) {
  const panels: Container[] = [];
  let title: Container["children"] = [];
  for (const child of group.children) {
    if (child.type === "code") {
      const label =
        fences.get(child)?.tab?.trim() ||
        child.lang ||
        `Code ${String(panels.length + 1)}`;
      panels.push({
        ...group,
        name: "tab",
        label,
        children: [...title, child],
      });
      title = [];
    } else {
      const last = panels.at(-1);
      if (last && child.type === "paragraph" && descriptions.has(child))
        last.children.push(child);
      else title.push(child);
    }
  }
  group.children = panels;
}

// Without a blank line remark keeps the marker and rich caption in one
// paragraph. Split just the boundary text, retaining inline Markdown nodes.
function splitCaptionMarkers(node: BlockContent): BlockContent[] {
  if (node.type !== "paragraph") return [node];
  const first = node.children[0],
    last = node.children.at(-1);
  const open =
    first?.type === "text"
      ? /^(%% (?:title|description))[ \t]*\r?\n/u.exec(first.value)
      : null;
  const close =
    last?.type === "text"
      ? /\r?\n%% \/description[ \t]*$/u.exec(last.value)
      : null;
  if (!open && !close) return [node];
  if (close && last?.type === "text")
    last.value = last.value.slice(0, close.index);
  if (open && first?.type === "text")
    first.value = first.value.slice(open[0].length);
  node.children = node.children.filter(
    (c) => c.type !== "text" || c.value.length > 0,
  );
  return [
    ...(open?.[1] ? [textParagraph(open[1])] : []),
    ...(node.children.length ? [node] : []),
    ...(close ? [textParagraph(DESCRIPTION_CLOSE)] : []),
  ];
}

/** Test helper: plain-text paragraph node. */
export function textParagraph(value: string): Paragraph {
  const text: Text = { type: "text", value };
  const children: PhrasingContent[] = [text];
  return { type: "paragraph", children };
}
