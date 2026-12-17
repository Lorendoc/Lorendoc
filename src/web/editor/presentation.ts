import { markdown } from "@codemirror/lang-markdown";
import {
  defaultHighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView, lineNumbers, placeholder } from "@codemirror/view";
import { languages } from "@codemirror/language-data";

import { codeKeymapExtension } from "./livePreview/codeKeymap";
import { createLivePreview } from "./livePreview/decorations";
import { listKeymapExtension } from "./livePreview/listKeymap";

export type EditorPresentation = "visual" | "source";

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
  return markdown({ codeLanguages: languages });
}

export function sourcePresentation(): Extension {
  return [
    lineNumbers(),
    syntaxHighlighting(defaultHighlightStyle),
    placeholder("Write Markdown..."),
    sourceTheme,
    EditorView.editorAttributes.of({ class: "cm-md-source" }),
  ];
}

export function visualPresentation(options: {
  resolveImageSrc: (markdownSrc: string) => string;
}): Extension {
  return [
    createLivePreview({ resolveImageSrc: options.resolveImageSrc }),
    listKeymapExtension(),
    codeKeymapExtension(),
    syntaxHighlighting(defaultHighlightStyle),
    visualTheme,
    EditorView.editorAttributes.of({ class: "cm-md-visual" }),
  ];
}
