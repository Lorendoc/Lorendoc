import type { Code } from "mdast";
import {
  readAttributes,
  validate,
  type Range,
  type Warn,
  type Rule,
} from "./syntax.js";

const rules = {
  title: "string",
  lineNumbers: "flag",
  start: "positive",
  highlight: "string",
  wrap: "flag",
} satisfies Record<string, Rule>;
const tabRules = { ...rules, tab: "string" } as const;

export function highlightRanges(
  value: string,
  lines: number,
  invalid: (entry: string) => void,
) {
  const ranges: { first: number; last: number }[] = [];
  for (const entry of value.split(",")) {
    const match = /^(\d+)(?:-(\d+))?$/u.exec(entry.trim());
    const first = Number(match?.[1]),
      last = Number(match?.[2] ?? first);
    if (first >= 1 && last >= first && last <= lines)
      ranges.push({ first, last });
    else invalid(entry);
  }
  return ranges;
}

// Bound work by the source line count even for many overlapping ranges.
export function highlightedLines(fence: Fence) {
  const result = new Set<number>();
  let end = 0;
  for (const { first, last } of [...fence.highlights].sort(
    (a, b) => a.first - b.first,
  )) {
    for (let i = Math.max(first, end + 1); i <= last; i++) result.add(i);
    end = Math.max(last, end);
  }
  return result;
}

export function parseFence(
  node: Code,
  source: string,
  inTabs: boolean,
  warn: Warn,
  lineStarts: readonly number[],
) {
  const from = node.position?.start.offset ?? 0;
  const end = node.position?.end.offset ?? from;
  const head = /^(`{3,}|~{3,})[ \t]*([^ \t\r\n]*)[ \t]*([^\r\n]*)/u.exec(
    source.slice(from, end),
  );
  if (!head?.[1]) return;
  const opening = { from, to: from + head[0].length };
  const raw = head[3] ?? "";
  const attrs = readAttributes(raw, opening.to - raw.length);
  const settings = attrs.some((a) => Object.hasOwn(tabRules, a.key))
    ? validate(attrs, inTabs ? tabRules : rules, warn)
    : {};
  const lastLine = lineStarts[(node.position?.end.line ?? 1) - 1] ?? from;
  const tail = source
    .slice(lastLine, end)
    .match(/^([ >\t]*)(`{3,}|~{3,})[ \t]*$/u);
  const closing =
    lastLine > from && tail?.[2]?.startsWith(head[1])
      ? { from: lastLine + (tail[1]?.length ?? 0), to: end }
      : undefined;
  const start = opening.to + (source.startsWith("\r\n", opening.to) ? 2 : 1);
  const body: Range = {
    from: Math.min(start, end),
    to: closing ? lastLine : end,
  };
  const lines = node.value.split(/\r\n?|\n/u).length;
  if (
    typeof settings.start === "number" &&
    settings.start > Number.MAX_SAFE_INTEGER - (lines - 1)
  ) {
    warn(
      "INVALID_ATTRIBUTE",
      "Last displayed line number exceeds the safe integer range",
      opening,
    );
    delete settings.start;
  }
  const highlight =
    typeof settings.highlight === "string" ? settings.highlight : "";
  const highlights = highlight
    ? highlightRanges(highlight, lines, (part) => {
        warn("INVALID_HIGHLIGHT", "Invalid source line range " + part, opening);
      })
    : [];
  return {
    node,
    diagram: !inTabs && node.lang?.toLowerCase() === "mermaid" && !!closing,
    opening,
    body,
    closing,
    attributes: attrs,
    highlight,
    lines,
    title: typeof settings.title === "string" ? settings.title : undefined,
    tab: typeof settings.tab === "string" ? settings.tab : undefined,
    start: typeof settings.start === "number" ? settings.start : 1,
    lineNumbers: settings.lineNumbers === true || settings.start !== undefined,
    wrap: settings.wrap === true,
    highlights,
  };
}
export type Fence = NonNullable<ReturnType<typeof parseFence>>;
