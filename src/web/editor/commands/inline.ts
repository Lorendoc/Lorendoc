import { markdownLanguage } from "@codemirror/lang-markdown";

type Tree = ReturnType<typeof markdownLanguage.parser.parse>;
type Node = Tree["topNode"];

function codeRun(node: Node | null, source: string, offset: number) {
  if (!node) return null;
  const outer = node;
  while (["StrongEmphasis", "Emphasis", "Strikethrough"].includes(node.name)) {
    const child: Node | null = node.firstChild?.nextSibling ?? null;
    if (
      !child ||
      child.from !== node.firstChild?.to ||
      child.to !== node.lastChild?.from
    )
      return null;
    node = child;
  }
  if (node.name !== "InlineCode" || !node.firstChild || !node.lastChild)
    return null;
  const from = outer.from - offset;
  const to = outer.to - offset;
  if (from < 0 || to > source.length) return null;
  const start = node.firstChild.to - offset;
  const end = node.lastChild.from - offset;
  return {
    from,
    to,
    start,
    end,
    prefix: source.slice(from, node.from - offset),
    suffix: source.slice(node.to - offset, to),
    ticks: source.slice(node.from - offset, start),
    text: source.slice(start, end),
  };
}

// Markdown treats emphasis markers inside backticks as literal code. Split
// the code span at selection boundaries and style the middle span externally.
function editCode(
  source: string,
  from: number,
  to: number,
  marker: string,
  tree: Tree,
  offset: number,
) {
  let node = tree.resolveInner(offset + from, 1);
  while (node.parent && node.name !== "InlineCode") node = node.parent;
  while (node.parent && codeRun(node.parent, source, offset))
    node = node.parent;
  const run = codeRun(node, source, offset);
  if (!run || to > run.to) return null;
  const start = Math.max(run.start, from);
  const end = Math.min(run.end, to);
  if (start >= end) return null;
  const { prefix, suffix } = toggleMarkers(
    run.prefix,
    run.suffix,
    marker,
    marker,
  );
  const split = (text: string) =>
    text ? run.prefix + run.ticks + text + run.ticks + run.suffix : "";
  const left = split(source.slice(run.start, start));
  const right = split(source.slice(end, run.end));
  const previous =
    !left && node.prevSibling?.to === node.from
      ? codeRun(node.prevSibling, source, offset)
      : null;
  const next =
    !right && node.nextSibling?.from === node.to
      ? codeRun(node.nextSibling, source, offset)
      : null;
  const joinLeft = previous?.prefix === prefix && previous.ticks === run.ticks;
  const joinRight = next?.prefix === prefix && next.ticks === run.ticks;
  const changeFrom = joinLeft ? previous.from : run.from;
  const before = left + prefix + run.ticks + (joinLeft ? previous.text : "");
  const after = (joinRight ? next.text : "") + run.ticks + suffix + right;
  const anchor = changeFrom + before.length;
  return {
    from: changeFrom,
    to: joinRight ? next.to : run.to,
    insert: before + source.slice(start, end) + after,
    anchor,
    head: anchor + end - start,
  };
}

/** Accept a selection with or without the Markdown delimiters hidden in Visual. */
export function inlineEdit(
  source: string,
  start: number,
  end: number,
  before: string,
  after: string,
  tree?: Tree,
  offset = 0,
) {
  const selected = source.slice(start, end);
  const trimmed = selected.trim();
  let from = trimmed ? start + selected.indexOf(trimmed) : start;
  let to = trimmed ? from + trimmed.length : end;
  if (
    before === after &&
    ["**", "*", "~~"].includes(before) &&
    source.includes("`")
  ) {
    const code = editCode(
      source,
      from,
      to,
      before,
      tree ?? markdownLanguage.parser.parse(source),
      offset,
    );
    if (code) return code;
  }
  let left = from;
  let right = to;
  let prefix = "";
  let suffix = "";

  if (before === after) {
    // A drag can include just one of the two concealed markers.
    while (left < right && /[*_~`]/u.test(source.charAt(left))) left++;
    while (right > left && /[*_~`]/u.test(source.charAt(right - 1))) right--;
    const opening = /[*_~`]+$/u.exec(source.slice(0, left))?.[0] ?? "";
    const closing = /^[*_~`]+/u.exec(source.slice(right))?.[0] ?? "";
    let pairs = 0;
    while (
      pairs < opening.length &&
      opening[opening.length - 1 - pairs] === closing[pairs]
    )
      pairs++;
    if (pairs && left < right && left - pairs <= from && right + pairs >= to) {
      from = left - pairs;
      to = right + pairs;
      prefix = opening.slice(-pairs);
      suffix = closing.slice(0, pairs);
    } else {
      left = from;
      right = to;
    }
  }

  const inner = source.slice(left, right) || "text";
  ({ prefix, suffix } = toggleMarkers(prefix, suffix, before, after));
  const anchor = from + prefix.length;
  return {
    from,
    to,
    insert: prefix + inner + suffix,
    anchor,
    head: anchor + inner.length,
  };
}

function toggleMarkers(
  prefix: string,
  suffix: string,
  before: string,
  after: string,
) {
  // Match a whole run and its mirror. In **~~*word*~~** only the inner
  // pair of stars represents italic.
  const markers = prefix.matchAll(/\*+|_+|~+|\x60+/gu);
  let index = -1;
  if (before === after) {
    for (const match of markers) {
      const run = match[0];
      const emphasis = run.startsWith("*") || run.startsWith("_");
      if (
        before === "*"
          ? emphasis && run.length % 2 === 1
          : before === "**"
            ? emphasis && run.length >= 2
            : run === before
      ) {
        index = match.index;
        break;
      }
    }
  }
  if (index >= 0) {
    const mirror = suffix.length - index;
    prefix = prefix.slice(0, index) + prefix.slice(index + before.length);
    suffix = suffix.slice(0, mirror - before.length) + suffix.slice(mirror);
  } else {
    prefix = before + prefix;
    suffix += after;
  }
  return { prefix, suffix };
}
