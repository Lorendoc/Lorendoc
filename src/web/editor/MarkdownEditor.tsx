/* eslint-disable @typescript-eslint/unbound-method */
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { search, searchKeymap } from "@codemirror/search";
import {
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
} from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  keymap,
  type ViewUpdate,
} from "@codemirror/view";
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
  getMarkdown,
  insertCodeBlock,
  insertHorizontalRule,
  insertTable,
  insertText,
  redoEdit,
  setHeadingLevel,
  undoEdit,
  wrapSelection,
} from "./commands/format";
import { getFocusedTableCell } from "./livePreview/tableFocus";
import {
  createMarkdownLanguage,
  type EditorPresentation,
  sourcePresentation,
  visualPresentation,
} from "./presentation";

import "./livePreview/styles.css";

export interface MarkdownEditorHandle {
  insertText(text: string): void;
  wrapSelection(before: string, after?: string): void;
  block(prefix: string, placeholderText?: string): void;
  insertImage(markdown: string): void;
  getSelectionText(): string;
  getMarkdown(): string;
  focus(): void;
  undo(): void;
  redo(): void;
  setHeadingLevel(level: number): void;
  insertCodeBlock(language?: string): void;
  insertHorizontalRule(): void;
  insertTable(rows?: number, cols?: number): void;
  getActiveFormats(): FormatActiveState;
}

interface MarkdownEditorProps {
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
    onChange,
    onCursorChange,
    onImageDrop,
    resolveImageSrc,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onCursorRef = useRef(onCursorChange);
  const onImageDropRef = useRef(onImageDrop);
  const resolveImageSrcRef = useRef(
    resolveImageSrc ?? ((src: string) => src),
  );
  const valueRef = useRef(value);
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
    insertImage(markdownText) {
      const focused = getFocusedTableCell();
      if (focused !== null) {
        const snippet = markdownText.trim();
        focused.insertText(snippet.startsWith("!") ? snippet : snippet);
        focused.commit();
        return;
      }
      const view = editorRef.current;
      if (view !== null) {
        insertText(view, markdownText);
      }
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
      const view = editorRef.current;
      return view === null ? valueRef.current : getMarkdown(view);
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
          onChangeRef.current(update.state.doc.toString());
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
      drawSelection(),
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
    const currentValue = view.state.doc.toString();
    if (currentValue === value) {
      return;
    }
    view.dispatch({
      changes: { from: 0, to: currentValue.length, insert: value },
      selection: EditorSelection.cursor(
        Math.min(view.state.selection.main.head, value.length),
      ),
    });
  }, [value]);

  return (
    <div
      ref={hostRef}
      className={`editor-host editor-host-${presentation}`}
    />
  );
});
