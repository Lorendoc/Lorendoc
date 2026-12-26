import type { RootContent, Root } from "mdast";
import { parseBlocks } from "./markdown.js";
import { parseFence, type Fence } from "./fences.js";
import {
  readAttributes,
  registry,
  validate,
  type Name,
  type Container,
  type Range,
  type Warning,
  type Warn,
} from "./syntax.js";
export {
  calloutTitles,
  type CalloutKind,
  registry,
  type Name,
  type Container,
  type Warning,
  type Range,
  type Attribute,
} from "./syntax.js";
export { highlightedLines, highlightRanges, type Fence } from "./fences.js";

function header(raw: string, from: number, warn: Warn) {
  const opening = { from, to: from + raw.length };
  const match =
    /^(:{3,})([a-z][a-z0-9-]*)(?:\[((?:[^\]\\]|\\[\\\]])*)\])?(?:\{(.*)\})?[ \t]*$/u.exec(
      raw,
    );
  if (!match?.[1] || !match[2]) {
    warn("INVALID_MARKER", "Malformed container opener", opening);
    return;
  }
  if (!Object.hasOwn(registry, match[2])) {
    warn("UNKNOWN_EXTENSION", "Unknown container " + match[2], opening);
    return;
  }
  const name = match[2] as Name;
  const rule = registry[name];
  const label = match[3]?.replace(/\\([\\\]])/gu, "$1");
  if (
    (rule.label === "required" && !label?.trim()) ||
    (rule.label === "none" && label !== undefined)
  ) {
    warn("INVALID_MARKER", "Invalid label for " + name, opening);
    return;
  }
  const labelStart = from + match[1].length + name.length + 1;
  const attrs = readAttributes(
    match[4] ?? "",
    labelStart + (match[3] === undefined ? 0 : match[3].length + 2),
  );
  return {
    name,
    opening,
    attributes: attrs,
    settings: { ...rule.defaults, ...validate(attrs, rule.attributes, warn) },
    ...(label !== undefined
      ? {
          label,
          labelRange: {
            from: labelStart,
            to: labelStart + (match[3]?.length ?? 0),
          },
        }
      : {}),
  };
}

function codeGroup(nodes: RootContent[], source: string) {
  let count = 0;
  let state: "before" | "title" | "after" | "description" = "before";
  for (const n of nodes) {
    const raw = source.slice(n.position?.start.offset, n.position?.end.offset);
    if (
      n.type === "code" &&
      /^(`{3,}|~{3,})/u.test(raw) &&
      state !== "description"
    ) {
      count++;
      state = "after";
      continue;
    }
    if (n.type !== "paragraph") return false;
    if (
      /^%% title(?:\r?\n|$)/u.test(raw) &&
      (state === "before" || state === "after")
    ) {
      state = "title";
      continue;
    }
    if (/^%% description(?:\r?\n|$)/u.test(raw) && state === "after")
      state = "description";
    if (state === "description" && /(?:^|\n)%% \/description$/u.test(raw)) {
      state = "before";
      continue;
    }
    if (state !== "description" && state !== "title") return false;
  }
  return count > 0 && (state === "after" || state === "before");
}

function validChildren(name: Name, children: RootContent[], source: string) {
  const policy = registry[name].children;
  switch (policy) {
    case "code":
      return codeGroup(children, source);
    case "blocks":
      return true;
    case "markdown":
      return children.every((c) => c.type !== "extension");
    default:
      return (
        children.length > 0 &&
        children.every((c) => c.type === "extension" && c.name === policy)
      );
  }
}

/** All ranges are half-open UTF-16 offsets into the original source. */
export function parseExtensions(source: string) {
  const tree: Root = parseBlocks(source);
  const diagnostics: Warning[] = [];
  const fences: Fence[] = [];
  const lines = [0];
  for (const m of source.matchAll(/\r\n?|\n/gu))
    lines.push(m.index + m[0].length);
  const warn: Warn = (code, message, { from, to }) => {
    let lo = 0,
      hi = lines.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if ((lines[mid] ?? 0) <= from) lo = mid;
      else hi = mid;
    }
    diagnostics.push({
      severity: "warning",
      code,
      message,
      from,
      to,
      line: lo + 1,
      column: from - (lines[lo] ?? 0) + 1,
    });
  };

  function recoverMarker(range: Range, line: number) {
    const column = range.from - (lines[line - 1] ?? 0) + 1;
    return literal(source.slice(range.from, range.to), {
      start: { line, column, offset: range.from },
      end: { line, column: column + range.to - range.from, offset: range.to },
    });
  }

  // Pair only siblings. A marker cannot escape its list item or quote.
  function group(
    nodes: RootContent[],
    ancestors: Name[],
    enclosingWidth = Infinity,
  ) {
    const stack: { index: number; width: number }[] = [];
    const pairs = new Map<number, number>();
    const markers = new Map<number, string>();
    for (const [i, n] of nodes.entries()) {
      if (n.type !== "thematicBreak" || !n.position) continue;
      const raw = source.slice(n.position.start.offset, n.position.end.offset);
      const width = /^:+/u.exec(raw)?.[0].length;
      if (!width) continue;
      markers.set(i, raw);
      if (raw.trimEnd().length !== width) {
        stack.push({ index: i, width });
        continue;
      }
      const top = stack.at(-1);
      if (top?.width === width) {
        stack.pop();
        pairs.set(top.index, i);
      } else
        warn("INVALID_MARKER", "Unmatched closing marker", {
          from: n.position.start.offset ?? 0,
          to: n.position.end.offset ?? 0,
        });
    }
    for (const { index } of stack) {
      const p = nodes[index]?.position;
      warn("UNCLOSED_CONTAINER", "Missing closing marker", {
        from: p?.start.offset ?? 0,
        to: p?.end.offset ?? 0,
      });
    }

    function build(
      first: number,
      end: number,
      path: Name[],
      outerWidth: number,
    ): RootContent[] {
      const result: RootContent[] = [];
      for (let i = first; i < end; i++) {
        const node = nodes[i];
        if (!node) continue;
        const raw = markers.get(i);
        if (raw === undefined || !node.position) {
          if (
            node.type === "blockquote" ||
            node.type === "listItem" ||
            node.type === "footnoteDefinition"
          ) {
            group(node.children, path, outerWidth);
          } else if (node.type === "list") {
            for (const item of node.children)
              group(item.children, path, outerWidth);
          }
          result.push(node);
          continue;
        }
        const close = pairs.get(i);
        const from = node.position.start.offset ?? 0;
        if (close !== undefined) {
          const last = nodes[close]?.position;
          const h = header(raw, from, warn);
          const width = /^:+/u.exec(raw)?.[0].length ?? 0;
          if (last && h) {
            const parent = path.at(-1);
            if (
              path.length >= 8 ||
              width >= outerWidth ||
              (h.name === "tab" &&
                (parent !== "tabs" || path.length === ancestors.length)) ||
              (parent !== undefined &&
                registry[parent].children === "markdown") ||
              ((h.name === "tabs" || h.name === "code-tabs") &&
                path.some((a) => a === "tabs" || a === "code-tabs"))
            ) {
              warn(
                "INVALID_NESTING",
                "Invalid nesting of " + h.name,
                h.opening,
              );
            } else {
              const children = build(i + 1, close, [...path, h.name], width);
              if (validChildren(h.name, children, source)) {
                const container: Container = {
                  type: "extension",
                  ...h,
                  children,
                  position: { start: node.position.start, end: last.end },
                  body: {
                    from: lines[node.position.start.line] ?? h.opening.to,
                    to: lines[last.start.line - 1] ?? 0,
                  },
                  closing: {
                    from: last.start.offset ?? 0,
                    to: last.end.offset ?? 0,
                  },
                };
                result.push(container);
                i = close;
                continue;
              }
              warn(
                "INVALID_CHILDREN",
                "Invalid content for " + h.name,
                h.opening,
              );
              result.push(literal(raw, node.position));
              for (const child of children) {
                // A tab cannot survive as an active orphan after group recovery.
                if (child.type === "extension" && child.name === "tab") {
                  result.push(
                    recoverMarker(child.opening, child.position.start.line),
                  );
                  for (const part of child.children) result.push(part);
                  result.push(
                    recoverMarker(child.closing, child.position.end.line),
                  );
                } else result.push(child);
              }
              result.push(literal(markers.get(close) ?? "", last));
              i = close;
              continue;
            }
          }
        }
        result.push(literal(raw, node.position));
      }
      return result;
    }
    const grouped = build(0, nodes.length, ancestors, enclosingWidth);
    nodes.length = 0;
    for (const n of grouped) nodes.push(n);
  }

  function collect(nodes: RootContent[], inTabs = false) {
    for (const n of nodes) {
      if (n.type === "code") {
        const fence = parseFence(n, source, inTabs, warn, lines);
        if (fence) fences.push(fence);
      } else if ("children" in n)
        collect(n.children, n.type === "extension" && n.name === "code-tabs");
    }
  }
  group(tree.children, []);
  collect(tree.children);
  return {
    tree,
    fences,
    diagnostics: diagnostics.sort((a, b) => a.from - b.from),
  };
}
function literal(
  value: string,
  position: NonNullable<RootContent["position"]>,
): RootContent {
  return {
    type: "paragraph",
    position,
    children: [{ type: "text", value, position }],
  };
}
