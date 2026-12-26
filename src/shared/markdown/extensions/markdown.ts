import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified, type Data } from "unified";
import type { RootContent } from "mdast";

// Only claim a single flow line. Standard Markdown still decides whether
// we're inside a fence, a list, a quote, or an indented code block.
// A temporary thematicBreak gives us a positioned block without enabling
// inline directives. The pairing pass consumes all colon-prefixed sentinels.
function markers(
  protectedLines: ReadonlySet<number>,
): NonNullable<Data["micromarkExtensions"]>[number] {
  return {
    flow: {
      58: {
        tokenize(effects, ok, nok) {
          if (protectedLines.has(this.now().line)) return nok;
          let count = 0;
          const interrupt = this.interrupt;
          return function scan(code) {
            if (count === 0) effects.enter("thematicBreak");
            if (code === 58) {
              count++;
              effects.consume(code);
              return scan;
            }
            if (count < 3) return nok(code);
            if (code !== null && code >= 0 && code !== 32 && interrupt)
              return nok(code);
            return rest(code);
          };
          function rest(code: number | null): ReturnType<typeof ok> {
            // micromark represents CR, LF and CRLF as -5 through -3.
            if (code === null || code <= -3) {
              effects.exit("thematicBreak");
              return ok(code);
            }
            effects.consume(code);
            return rest;
          }
        },
      },
    },
  };
}
const standard = unified().use(remarkParse).use(remarkGfm).freeze();
function processor(protectedLines: ReadonlySet<number>) {
  return standard()
    .use(function () {
      const data = this.data();
      (data.micromarkExtensions ??= []).push(markers(protectedLines));
    })
    .freeze();
}
const extended = processor(new Set());

export function parseBlocks(source: string) {
  if (!source.includes(":::")) return standard.parse(source);
  // A closer can interrupt a paragraph. Ask CommonMark about multiline
  // code spans before allowing that interruption on ambiguous lines.
  if (!/(?:^|[^`])`{1,2}(?!`)|[^\s`]`{3,}/u.test(source))
    return extended.parse(source);
  const protectedLines = new Set<number>();
  function visit(nodes: RootContent[]) {
    for (const node of nodes) {
      if (node.type === "inlineCode" && node.position) {
        for (
          let line = node.position.start.line + 1;
          line <= node.position.end.line;
          line++
        )
          protectedLines.add(line);
      } else if ("children" in node) visit(node.children);
    }
  }
  visit(standard.parse(source).children);
  return (protectedLines.size ? processor(protectedLines) : extended).parse(
    source,
  );
}
