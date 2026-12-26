import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { fenceAt } from "../visual/extensions/blocks";
import { codePanelAction } from "../visual/extensions/groups";

export const TITLE_MARKER = "%% title";
export const DESCRIPTION_OPEN = "%% description";
export const DESCRIPTION_CLOSE = "%% /description";

export type CodeCaptionRegion = {
  /** Inclusive line number of `%% title` (1-based), or null. */
  titleMarkerLine: number | null;
  /** First content line of title (1-based), or null. */
  titleFromLine: number | null;
  /** Last content line of title (1-based, inclusive), or null. */
  titleToLine: number | null;
  fenceFrom: number;
  fenceTo: number;
  fenceFromLine: number;
  fenceToLine: number;
  descriptionMarkerLine: number | null;
  descriptionFromLine: number | null;
  descriptionToLine: number | null;
  descriptionCloseLine: number | null;
  /** Full range covering title+fence+description for delete/duplicate. */
  bundleFrom: number;
  bundleTo: number;
};

function lineText(doc: Text, lineNumber: number): string {
  return doc.line(lineNumber).text.trim();
}

function isFenceOpen(text: string): boolean {
  return /^(?:```+|~~~+)\S*/u.test(text.trim());
}

function isFenceClose(text: string): boolean {
  return /^(?:```+|~~~+)\s*$/u.test(text.trim());
}

/** Find the fenced code range that contains `pos` (or starts at pos). */
export function findFenceAround(
  doc: Text,
  pos: number,
): { from: number; to: number; fromLine: number; toLine: number } | null {
  const startLine = doc.lineAt(Math.max(0, Math.min(pos, doc.length))).number;
  const parsed = fenceAt(doc, pos);
  if (parsed?.closing) {
    const end = doc.lineAt(parsed.closing.from);
    return {
      from: doc.line(startLine).from,
      to: end.to,
      fromLine: startLine,
      toLine: end.number,
    };
  }
  let openLine = -1;
  for (let n = startLine; n >= 1; n -= 1) {
    const text = doc.line(n).text;
    if (isFenceClose(text) && n < startLine) {
      break;
    }
    if (isFenceOpen(text) && !isFenceClose(text)) {
      openLine = n;
      break;
    }
  }
  if (openLine < 0) {
    return null;
  }

  let closeLine = -1;
  for (let n = openLine + 1; n <= doc.lines; n += 1) {
    if (isFenceClose(doc.line(n).text)) {
      closeLine = n;
      break;
    }
  }
  if (closeLine < 0) {
    return null;
  }

  return {
    from: doc.line(openLine).from,
    to: doc.line(closeLine).to,
    fromLine: openLine,
    toLine: closeLine,
  };
}

export function resolveCodeCaptionRegion(
  doc: Text,
  fenceFrom: number,
): CodeCaptionRegion | null {
  const fence = findFenceAround(doc, fenceFrom);
  if (fence === null) {
    return null;
  }

  let titleMarkerLine: number | null = null;
  let titleFromLine: number | null = null;
  let titleToLine: number | null = null;

  if (fence.fromLine > 1) {
    const prev = fence.fromLine - 1;
    // Walk back over blank lines to find %% title
    let probe = prev;
    while (probe >= 1 && doc.line(probe).text.trim().length === 0) {
      probe -= 1;
    }
    // Title content ends at last non-blank before fence
    let contentEnd = fence.fromLine - 1;
    while (contentEnd >= 1 && doc.line(contentEnd).text.trim().length === 0) {
      contentEnd -= 1;
    }
    // Find %% title above content
    for (let n = contentEnd; n >= 1; n -= 1) {
      if (lineText(doc, n) === TITLE_MARKER) {
        // Ensure only blank lines / title content between marker and fence
        let ok = true;
        for (let k = n + 1; k < fence.fromLine; k += 1) {
          const t = doc.line(k).text.trim();
          if (
            t === DESCRIPTION_OPEN ||
            t === DESCRIPTION_CLOSE ||
            isFenceOpen(t)
          ) {
            ok = false;
            break;
          }
        }
        if (ok) {
          titleMarkerLine = n;
          if (n + 1 <= contentEnd) {
            titleFromLine = n + 1;
            titleToLine = contentEnd;
          } else {
            titleFromLine = null;
            titleToLine = null;
          }
        }
        break;
      }
      // Stop if we hit another structural marker
      const t = lineText(doc, n);
      if (
        t === DESCRIPTION_CLOSE ||
        t === DESCRIPTION_OPEN ||
        isFenceClose(t) ||
        t.startsWith(":::")
      ) {
        break;
      }
    }
  }

  let descriptionMarkerLine: number | null = null;
  let descriptionFromLine: number | null = null;
  let descriptionToLine: number | null = null;
  let descriptionCloseLine: number | null = null;

  if (fence.toLine < doc.lines) {
    let next = fence.toLine + 1;
    while (next <= doc.lines && doc.line(next).text.trim().length === 0) {
      next += 1;
    }
    if (next <= doc.lines && lineText(doc, next) === DESCRIPTION_OPEN) {
      descriptionMarkerLine = next;
      let close = -1;
      for (let n = next + 1; n <= doc.lines; n += 1) {
        if (isFenceOpen(lineText(doc, n)) || lineText(doc, n).startsWith(":::"))
          break;
        if (lineText(doc, n) === DESCRIPTION_CLOSE) {
          close = n;
          break;
        }
      }
      if (close > next) {
        descriptionCloseLine = close;
        if (next + 1 <= close - 1) {
          descriptionFromLine = next + 1;
          descriptionToLine = close - 1;
        }
      } else {
        descriptionMarkerLine = null;
      }
    }
  }

  const bundleFromLine = titleMarkerLine ?? fence.fromLine;
  const bundleToLine = descriptionCloseLine ?? fence.toLine;

  return {
    titleMarkerLine,
    titleFromLine,
    titleToLine,
    fenceFrom: fence.from,
    fenceTo: fence.to,
    fenceFromLine: fence.fromLine,
    fenceToLine: fence.toLine,
    descriptionMarkerLine,
    descriptionFromLine,
    descriptionToLine,
    descriptionCloseLine,
    bundleFrom: doc.line(bundleFromLine).from,
    bundleTo: doc.line(bundleToLine).to,
  };
}

export function hasTitle(region: CodeCaptionRegion): boolean {
  return region.titleMarkerLine !== null;
}

export function hasDescription(region: CodeCaptionRegion): boolean {
  return (
    region.descriptionMarkerLine !== null &&
    region.descriptionCloseLine !== null
  );
}

export function addTitle(view: EditorView, fenceFrom: number): void {
  const region = resolveCodeCaptionRegion(view.state.doc, fenceFrom);
  if (region === null || hasTitle(region)) {
    return;
  }
  const insert = `${TITLE_MARKER}\nTitle\n\n`;
  view.dispatch({
    changes: { from: region.fenceFrom, to: region.fenceFrom, insert },
    selection: {
      anchor: region.fenceFrom + TITLE_MARKER.length + 1,
      head: region.fenceFrom + TITLE_MARKER.length + 1 + "Title".length,
    },
    scrollIntoView: true,
  });
}

export function removeTitle(view: EditorView, fenceFrom: number): void {
  const region = resolveCodeCaptionRegion(view.state.doc, fenceFrom);
  if (region === null || region.titleMarkerLine === null) {
    return;
  }
  const doc = view.state.doc;
  const from = doc.line(region.titleMarkerLine).from;
  // Remove through blank line(s) before fence
  const to = region.fenceFrom;
  view.dispatch({
    changes: { from, to, insert: "" },
  });
}

export function addDescription(view: EditorView, fenceFrom: number): void {
  const region = resolveCodeCaptionRegion(view.state.doc, fenceFrom);
  if (region === null || hasDescription(region)) {
    return;
  }
  const insert = `\n\n${DESCRIPTION_OPEN}\nDescription\n${DESCRIPTION_CLOSE}`;
  view.dispatch({
    changes: { from: region.fenceTo, to: region.fenceTo, insert },
    selection: {
      anchor: region.fenceTo + 2 + DESCRIPTION_OPEN.length + 1,
      head:
        region.fenceTo + 2 + DESCRIPTION_OPEN.length + 1 + "Description".length,
    },
    scrollIntoView: true,
  });
}

export function removeDescription(view: EditorView, fenceFrom: number): void {
  const region = resolveCodeCaptionRegion(view.state.doc, fenceFrom);
  if (
    region === null ||
    region.descriptionMarkerLine === null ||
    region.descriptionCloseLine === null
  ) {
    return;
  }
  const doc = view.state.doc;
  let from = doc.line(region.descriptionMarkerLine).from;
  // Also eat blank line(s) between fence and description open
  if (region.descriptionMarkerLine > region.fenceToLine + 1) {
    from = doc.line(region.fenceToLine + 1).from;
  } else if (
    region.descriptionMarkerLine === region.fenceToLine + 1 &&
    region.fenceTo < doc.length
  ) {
    // description starts on next line — include leading newline after fence
    from = region.fenceTo;
  }
  const to = doc.line(region.descriptionCloseLine).to;
  view.dispatch({
    changes: { from, to, insert: "" },
  });
}

export function duplicateCodeBlock(view: EditorView, fenceFrom: number): void {
  if (codePanelAction(view, fenceFrom, "duplicate")) return;
  const region = resolveCodeCaptionRegion(view.state.doc, fenceFrom);
  if (region === null) {
    return;
  }
  const slice = view.state.doc.sliceString(region.bundleFrom, region.bundleTo);
  const insert = `\n\n${slice}`;
  view.dispatch({
    changes: { from: region.bundleTo, to: region.bundleTo, insert },
  });
}

export function deleteCodeBlock(view: EditorView, fenceFrom: number): void {
  if (codePanelAction(view, fenceFrom, "delete")) return;
  const region = resolveCodeCaptionRegion(view.state.doc, fenceFrom);
  if (region === null) {
    return;
  }
  let from = region.bundleFrom;
  let to = region.bundleTo;
  const doc = view.state.doc;
  // Trim surrounding extra blank line if present
  if (to < doc.length && doc.sliceString(to, to + 1) === "\n") {
    to += 1;
  }
  if (from > 0 && doc.sliceString(from - 1, from) === "\n") {
    from -= 1;
  }
  view.dispatch({
    changes: { from, to, insert: "" },
  });
}

export function codeBlockBodyText(doc: Text, fenceFrom: number): string {
  const fence = findFenceAround(doc, fenceFrom);
  if (fence === null) {
    return "";
  }
  const lines: string[] = [];
  for (let n = fence.fromLine + 1; n < fence.toLine; n += 1) {
    lines.push(doc.line(n).text);
  }
  return lines.join("\n");
}
