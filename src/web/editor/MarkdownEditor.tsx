/* eslint-disable @typescript-eslint/unbound-method */
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  isolateHistory,
} from "@codemirror/commands";
import { search, searchKeymap } from "@codemirror/search";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
} from "@codemirror/state";
import { EditorView, keymap, type ViewUpdate } from "@codemirror/view";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";

import {
  applyBlockPrefix,
  detectActiveFormats,
  type FormatActiveState,
  insertCodeBlock,
  insertHorizontalRule,
  insertTable,
  insertText,
  redoEdit,
  setHeadingLevel,
  undoEdit,
  wrapSelection,
} from "./commands/format";
import {
  getFocusedTableCell,
  type InsertionTarget,
} from "./livePreview/tableFocus";
import {
  createMarkdownLanguage,
  type EditorPresentation,
  sourcePresentation,
  visualPresentation,
} from "./presentation";

import "./livePreview/styles.css";
import { calloutMenu } from "./visual/extensions/callouts";
import { containerMenu } from "./visual/extensions/containerHeader";

const loadedSource = Annotation.define<string>();

// CodeMirror offsets count a CRLF as one character. Apply edits to the
// original lines so changing one title never normalizes unrelated endings.
function updatedSource(previous: string, update: ViewUpdate): string {
  const loaded = update.transactions[0]?.annotation(loadedSource);
  if (loaded !== undefined) return loaded;
  if (!previous.includes("\r")) return update.state.doc.toString();
  const starts = [0];
  for (const match of previous.matchAll(/\r\n?|\n/gu)) {
    starts.push(match.index + match[0].length);
  }
  const offset = (pos: number) => {
    const line = update.startState.doc.lineAt(pos);
    return (starts[line.number - 1] ?? line.from) + pos - line.from;
  };
  const separator = /\r\n?|\n/u.exec(previous)?.[0] ?? "\n";
  let result = "";
  let cursor = 0;
  update.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
    result +=
      previous.slice(cursor, offset(from)) +
      inserted.sliceString(0, inserted.length, separator);
    cursor = offset(to);
  });
  return result + previous.slice(cursor);
}

export interface MarkdownEditorHandle {
  insertText(text: string): void;
  wrapSelection(before: string, after?: string): void;
  block(prefix: string, placeholderText?: string): void;
  captureInsertion(): InsertionTarget | null;
  getSelectionText(): string;
  getMarkdown(): string;
  removeEmptyLinks(): void;
  markSaveBoundary(): void;
  hasFocus(): boolean;
  focus(): void;
  undo(): void;
  redo(): void;
  setHeadingLevel(level: number): void;
  insertCodeBlock(language?: string): void;
  openCalloutMenu(anchor: HTMLElement): void;
  openContainerMenu(anchor: HTMLElement): void;
  insertHorizontalRule(): void;
  insertTable(rows?: number, cols?: number): void;
  getActiveFormats(): FormatActiveState;
}

export interface LinkTarget extends InsertionTarget {
  insert(markdown: string): boolean;
  url?: string;
  originalLabel?: string;
  originalDestination?: string;
  titleSuffix?: string;
  from?: number;
}

// A URL can occur in the label too. Only inspect the destination after "](".
function inlineLink(
  node: ReturnType<typeof syntaxTree>["topNode"],
  source: string,
) {
  const [, endLabel, open, close] = node.getChildren("LinkMark");
  if (!endLabel || !open || !close) return null;
  const destination = node
    .getChildren("URL")
    .find((url) => url.from >= open.to);
  const raw = destination ? source.slice(destination.from, destination.to) : "";
  return {
    originalLabel: source.slice(node.from + 1, endLabel.from),
    originalDestination: raw,
    url:
      raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1).trim() : raw,
    titleSuffix: destination ? source.slice(destination.to, close.from) : "",
  };
}

interface MarkdownEditorProps {
  onEditLink?(target: LinkTarget): void;
  value: string;
  presentation: EditorPresentation;
  onChange(value: string): void;
  onCursorChange(position: { line: number; column: number }): void;
  onImageDrop(file: File): Promise<void>;
  resolveImageSrc?: (markdownSrc: string) => string;
}

export const MarkdownEditor = forwardRef<
  MarkdownEditorHandle,
  MarkdownEditorProps
>(function MarkdownEditor(
  {
    value,
    presentation,
    onEditLink,
    onChange,
    onCursorChange,
    onImageDrop,
    resolveImageSrc,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<EditorView | null>(null);
  const editedLinkRef = useRef<{
    from: number;
    to: number;
    source: string;
  } | null>(null);
  const onChangeRef = useRef(onChange);
  const onCursorRef = useRef(onCursorChange);
  const onImageDropRef = useRef(onImageDrop);
  const resolveImageSrcRef = useRef(resolveImageSrc ?? ((src: string) => src));
  const valueRef = useRef(value);
  const sourceRef = useRef(value);
  const presentationCompartment = useMemo(() => new Compartment(), []);

  onChangeRef.current = onChange;
  onCursorRef.current = onCursorChange;
  onImageDropRef.current = onImageDrop;
  resolveImageSrcRef.current = resolveImageSrc ?? ((src: string) => src);
  valueRef.current = value;

  useImperativeHandle(ref, () => ({
    insertText(text) {
      const view = editorRef.current;
      if (view !== null) {
        insertText(view, text);
      }
    },
    wrapSelection(before, after = before) {
      const focused = getFocusedTableCell();
      if (focused !== null) {
        focused.wrapSelection(before, after);
        focused.commit();
        return;
      }
      const view = editorRef.current;
      if (view !== null) {
        wrapSelection(view, before, after);
      }
    },
    block(prefix, placeholderText = "text") {
      const view = editorRef.current;
      if (view !== null) {
        applyBlockPrefix(view, prefix, placeholderText);
      }
    },
    captureInsertion() {
      const view = editorRef.current;
      if (!view) return null;
      const focused = getFocusedTableCell();
      if (focused?.view === view) return focused.captureInsertion();
      const { doc, selection } = view.state;
      const { from, to } = selection.main;
      return {
        text: doc.sliceString(from, to),
        insert(markdown) {
          if (editorRef.current !== view || doc !== view.state.doc) return;
          view.dispatch({
            changes: { from, to, insert: markdown },
            selection: { anchor: from + markdown.length },
            scrollIntoView: true,
          });
          view.focus();
        },
      };
    },
    getSelectionText() {
      const view = editorRef.current;
      if (view === null) {
        return "";
      }
      const selection = view.state.selection.main;
      return view.state.sliceDoc(selection.from, selection.to);
    },
    getMarkdown() {
      return sourceRef.current;
    },
    removeEmptyLinks() {
      const view = editorRef.current;
      if (!view) return;
      const source = view.state.doc.toString();
      if (!source.includes("](")) return;
      // Parse the full document, including content outside the rendered viewport.
      // Images, escaped examples and code are not Markdown Link nodes.
      const changes: { from: number; to: number; insert: string }[] = [];
      markdownLanguage.parser.parse(source).iterate({
        enter({ name, from, to, node }) {
          if (name !== "Link") return;
          const link = inlineLink(node, source);
          if (link && (!link.originalLabel.trim() || !link.url)) {
            changes.push({
              from,
              to,
              insert: link.originalLabel.trim() ? link.originalLabel : "",
            });
            return false;
          }
        },
      });
      if (changes.length)
        view.dispatch({ changes, annotations: isolateHistory.of("full") });
    },
    markSaveBoundary() {
      editorRef.current?.dispatch({ annotations: isolateHistory.of("full") });
    },
    hasFocus() {
      return editorRef.current?.hasFocus ?? false;
    },
    focus() {
      editorRef.current?.focus();
    },
    undo() {
      const view = editorRef.current;
      if (view !== null) {
        undoEdit(view);
      }
    },
    redo() {
      const view = editorRef.current;
      if (view !== null) {
        redoEdit(view);
      }
    },
    setHeadingLevel(level) {
      const view = editorRef.current;
      if (view !== null) {
        setHeadingLevel(view, level);
      }
    },
    openCalloutMenu(anchor) {
      const view = editorRef.current;
      if (view) calloutMenu(view, anchor);
    },
    openContainerMenu(anchor) {
      const view = editorRef.current;
      if (view) containerMenu(view, anchor);
    },
    insertCodeBlock(language) {
      const view = editorRef.current;
      if (view !== null) {
        insertCodeBlock(view, language);
      }
    },
    insertHorizontalRule() {
      const view = editorRef.current;
      if (view !== null) {
        insertHorizontalRule(view);
      }
    },
    insertTable(rows = 2, cols = 2) {
      const view = editorRef.current;
      if (view !== null) {
        insertTable(view, rows, cols);
      }
    },
    getActiveFormats() {
      const view = editorRef.current;
      if (view === null) {
        return detectActiveFormats(
          EditorState.create({ doc: valueRef.current }),
        );
      }
      return detectActiveFormats(view.state);
    },
  }));

  useEffect(() => {
    if (hostRef.current === null) {
      return undefined;
    }

    const updateListener = EditorView.updateListener.of(
      (update: ViewUpdate) => {
        if (update.docChanged) {
          const link = editedLinkRef.current;
          if (link) {
            const from = update.changes.mapPos(link.from, 1);
            const to = update.changes.mapPos(link.to, -1);
            if (from < to && update.state.sliceDoc(from, to) === link.source) {
              link.from = from;
              link.to = to;
            } else {
              editedLinkRef.current = null;
            }
          }
          sourceRef.current = updatedSource(sourceRef.current, update);
          onChangeRef.current(sourceRef.current);
        }

        if (update.selectionSet || update.docChanged) {
          const head = update.state.selection.main.head;
          const line = update.state.doc.lineAt(head);
          onCursorRef.current({
            line: line.number,
            column: head - line.from + 1,
          });
        }
      },
    );

    const imageDropHandlers = EditorView.domEventHandlers({
      drop(event, view) {
        const files = Array.from(event.dataTransfer?.files ?? []);
        const image = files.find((file) => file.type.startsWith("image/"));
        if (image === undefined) {
          return false;
        }
        event.preventDefault();
        void onImageDropRef.current(image);
        view.focus();
        return true;
      },
      paste(event, view) {
        const files = Array.from(event.clipboardData?.files ?? []);
        const image = files.find((file) => file.type.startsWith("image/"));
        if (image === undefined) {
          return false;
        }
        event.preventDefault();
        void onImageDropRef.current(image);
        view.focus();
        return true;
      },
    });

    const initialPresentation =
      presentation === "visual"
        ? visualPresentation({
            resolveImageSrc: (src) => resolveImageSrcRef.current(src),
          })
        : sourcePresentation();

    const extensions: Extension[] = [
      history(),
      createMarkdownLanguage(),
      search(),
      updateListener,
      imageDropHandlers,
      presentationCompartment.of(initialPresentation),
      keymap.of([
        {
          key: "Mod-b",
          run: (view) => {
            wrapSelection(view, "**");
            return true;
          },
        },
        {
          key: "Mod-i",
          run: (view) => {
            wrapSelection(view, "*");
            return true;
          },
        },
        {
          key: "Mod-Shift-x",
          run: (view) => {
            wrapSelection(view, "~~");
            return true;
          },
        },
        indentWithTab,
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
      ]),
      EditorView.lineWrapping,
    ];

    const state = EditorState.create({
      doc: valueRef.current,
      extensions,
    });

    const view = new EditorView({
      state,
      parent: hostRef.current,
    });

    editorRef.current = view;
    const head = view.state.selection.main.head;
    const line = view.state.doc.lineAt(head);
    onCursorRef.current({
      line: line.number,
      column: head - line.from + 1,
    });

    return () => {
      editorRef.current = null;
      view.destroy();
    };
    // Create once; presentation switches via compartment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presentationCompartment]);

  useEffect(() => {
    const view = editorRef.current;
    if (view === null) {
      return;
    }
    const next =
      presentation === "visual"
        ? visualPresentation({
            resolveImageSrc: (src) => resolveImageSrcRef.current(src),
          })
        : sourcePresentation();
    view.dispatch({
      effects: presentationCompartment.reconfigure(next),
    });
  }, [presentation, presentationCompartment]);

  useEffect(() => {
    const view = editorRef.current;
    if (view === null) {
      return;
    }
    if (sourceRef.current === value) {
      return;
    }
    if (view.state.doc.toString() === value.replace(/\r\n?/gu, "\n")) {
      sourceRef.current = value;
      return;
    }
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: loadedSource.of(value),
      selection: EditorSelection.cursor(
        Math.min(
          view.state.selection.main.head,
          view.state.toText(value).length,
        ),
      ),
    });
  }, [value]);

  return (
    <div
      ref={hostRef}
      onClickCapture={(event) => {
        const view = editorRef.current;
        if (
          !view ||
          presentation !== "visual" ||
          !onEditLink ||
          !(event.target instanceof Element) ||
          !view.state.selection.main.empty
        )
          return;
        const mark = event.target.closest<HTMLElement>("[data-link-from]");
        if (!mark) return;
        const from = Number(mark.dataset.linkFrom);
        const { doc } = view.state;
        let current = syntaxTree(view.state).resolveInner(from, 1);
        while (current.parent && current.name !== "Link")
          current = current.parent;
        if (current.name !== "Link" || current.from !== from) return;
        const link = inlineLink(current, doc.toString());
        if (!link) return;
        const range = {
          from,
          to: current.to,
          source: doc.sliceString(from, current.to),
        };
        editedLinkRef.current = range;
        event.preventDefault();
        onEditLink({
          ...link,
          from,
          text: link.originalLabel.replace(/\\([\\[\]])/gu, "$1"),
          insert(markdown) {
            if (editorRef.current !== view || editedLinkRef.current !== range)
              return false;
            editedLinkRef.current = null;
            if (range.source !== markdown) {
              view.dispatch({
                changes: { from: range.from, to: range.to, insert: markdown },
                selection: { anchor: range.from + markdown.length },
                annotations: isolateHistory.of("full"),
              });
            }
            view.focus();
            return true;
          },
        });
      }}
      onPasteCapture={(event) => {
        if (
          !(event.target instanceof Element) ||
          !event.target.closest("td, th")
        )
          return;
        const image = Array.from(event.clipboardData.files).find((file) =>
          file.type.startsWith("image/"),
        );
        if (image) {
          event.preventDefault();
          event.stopPropagation();
          void onImageDropRef.current(image);
        }
      }}
      className={`editor-host editor-host-${presentation}`}
    />
  );
});
