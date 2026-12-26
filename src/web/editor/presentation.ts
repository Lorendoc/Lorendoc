import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  defaultHighlightStyle,
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  EditorState,
  StateField,
  Transaction,
  type Extension,
} from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { languages } from "@codemirror/language-data";

import { codeKeymapExtension } from "./livePreview/codeKeymap";
import { createLivePreview } from "./livePreview/decorations";
import { listKeymapExtension } from "./livePreview/listKeymap";
import { inlineAt, inlineKeymap } from "./livePreview/inlineKeymap";

export type EditorPresentation = "visual" | "source";

const editorHighlight = HighlightStyle.define(
  defaultHighlightStyle.specs.map((style) =>
    "color" in style && typeof style.color === "string"
      ? {
          ...style,
          color:
            "light-dark(" +
            style.color +
            ", color-mix(in srgb, " +
            style.color +
            " 42%, white))",
        }
      : style,
  ),
);

const sourceTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "14px",
    backgroundColor: "transparent",
  },
  ".cm-scroller": {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    lineHeight: "1.6",
    padding: "1rem 0",
  },
  ".cm-gutters": {
    borderRight: "1px solid var(--color-border)",
    backgroundColor: "var(--color-surface-muted)",
    color: "var(--color-text-muted)",
  },
  ".cm-content": {
    padding: "0 1rem",
    caretColor: "var(--color-text)",
  },
  ".cm-focused": {
    outline: "none",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--color-editor-active-line)",
  },
  ".cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--color-selection)",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--color-accent)",
  },
});

const visualTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "transparent",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--color-editor-active-line)",
  },
  ".cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--color-selection)",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--color-accent)",
  },
});

export function createMarkdownLanguage(): Extension {
  return markdown({ base: markdownLanguage, codeLanguages: languages });
}

export function sourcePresentation(): Extension {
  return [
    drawSelection(),
    lineNumbers(),
    syntaxHighlighting(editorHighlight),
    placeholder("Write Markdown..."),
    sourceTheme,
    EditorView.editorAttributes.of({ class: "cm-md-source" }),
  ];
}

// Remember only the current run typed at the start of a label. A subsequent
// space separates that prefix from the span without moving existing words.
const inlinePrefix = StateField.define<number | null>({
  create: () => null,
  update(previous, tr) {
    if (!tr.docChanged && !tr.selection) return previous;
    const { main } = tr.startState.selection;
    if (!main.empty || tr.annotation(Transaction.userEvent) !== "input.type")
      return null;
    const head = tr.newSelection.main.head;
    if (head <= main.head || /\s/u.test(tr.newDoc.sliceString(head - 1, head)))
      return null;
    if (previous !== null) return previous;
    const span = inlineAt(tr.startState, main.head, 1);
    return span && main.head <= span.start && head > span.start
      ? span.from
      : null;
  },
});

// A visible span edge has two Markdown positions, on either side of the
// concealed delimiters. Keep typing inside the label until a separator.
const inlineEdgeTyping = EditorState.transactionFilter.of((tr) => {
  const state = tr.startState;
  const { main, ranges } = state.selection;
  if (
    tr.annotation(Transaction.userEvent) !== "input.type" ||
    ranges.length !== 1 ||
    !main.empty ||
    !tr.docChanged
  )
    return tr;
  const pos = main.head;
  const prefix = state.field(inlinePrefix);
  const left = state.doc.sliceString(Math.max(0, pos - 1), pos);
  const right = state.doc.sliceString(pos, pos + 1);
  if (
    prefix === null &&
    left !== ")" &&
    left !== "[" &&
    right !== "[" &&
    right !== "]" &&
    !/[*_~\x60]/u.test(left + right)
  )
    return tr;
  const edits: string[] = [];
  tr.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
    edits.push(from === pos && to === pos ? inserted.toString() : "");
  });
  const [text] = edits;
  if (edits.length !== 1 || !text) return tr;
  const length = text.length;
  const separator = /^\s+$/u.test(text);
  if (!separator && /[\s[\]\\]/u.test(text)) return tr;
  const pending = prefix === null ? null : inlineAt(state, pos, 1);
  if (separator && pending && pending.from === prefix) {
    const opening = state.sliceDoc(prefix, pending.start);
    return [
      tr,
      {
        sequential: true,
        changes: [
          { from: prefix, to: pending.start },
          { from: pos + length, insert: opening },
        ],
        selection: { anchor: pos + length - opening.length },
      },
    ];
  }
  for (const side of [-1, 1] as const) {
    const span = inlineAt(state, pos, side);
    if (!span) continue;
    let target: number;
    if (pos > span.end && !separator) target = span.end;
    else if (pos < span.start && !separator) target = span.start;
    else if (pos >= span.end && pos < span.to && separator) target = span.to;
    else if (pos <= span.start && pos > span.from && separator)
      target = span.from;
    else continue;
    const insertAt = target > pos ? target + length : target;
    return [
      tr,
      {
        sequential: true,
        changes: [
          { from: pos, to: pos + length },
          { from: insertAt, insert: text },
        ],
        selection: { anchor: target + length },
      },
    ];
  }
  return tr;
});

export function visualPresentation(options: {
  resolveImageSrc: (markdownSrc: string) => string;
}): Extension {
  return [
    createLivePreview({ resolveImageSrc: options.resolveImageSrc }),
    inlinePrefix,
    inlineEdgeTyping,
    inlineKeymap,
    listKeymapExtension(),
    codeKeymapExtension(),
    syntaxHighlighting(editorHighlight),
    visualTheme,
    EditorView.editorAttributes.of({ class: "cm-md-visual" }),
  ];
}
