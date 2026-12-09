/* eslint-disable @typescript-eslint/unbound-method */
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
  lineNumbers,
  placeholder,
  ViewUpdate,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
} from "@codemirror/language";
import { search, searchKeymap } from "@codemirror/search";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";

export interface MarkdownEditorHandle {
  insertText(text: string): void;
  wrapSelection(before: string, after?: string): void;
  block(prefix: string, placeholderText?: string): void;
  insertImage(markdown: string): void;
  getSelectionText(): string;
}

interface MarkdownEditorProps {
  value: string;
  onChange(value: string): void;
  onCursorChange(position: { line: number; column: number }): void;
  onImageDrop(file: File): Promise<void>;
}

const theme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "14px",
    backgroundColor: "transparent",
  },
  ".cm-scroller": {
    fontFamily:
      'ui-monospace, SFMono-Regular, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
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

export const MarkdownEditor = forwardRef<
  MarkdownEditorHandle,
  MarkdownEditorProps
>(function MarkdownEditor(
  { value, onChange, onCursorChange, onImageDrop },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef<(value: string) => void>((nextValue) => {
    onChange(nextValue);
  });
  const onCursorRef = useRef<
    (position: { line: number; column: number }) => void
  >((position) => {
    onCursorChange(position);
  });
  const onImageDropRef = useRef<(file: File) => Promise<void>>((file) =>
    onImageDrop(file),
  );
  const valueRef = useRef(value);
  const editableCompartment = useMemo(() => new Compartment(), []);

  onChangeRef.current = onChange;
  onCursorRef.current = onCursorChange;
  onImageDropRef.current = onImageDrop;
  valueRef.current = value;

  useImperativeHandle(ref, () => ({
    insertText(text) {
      const view = editorRef.current;
      if (view === null) {
        return;
      }

      const selection = view.state.selection.main;
      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: text },
        selection: { anchor: selection.from + text.length },
        scrollIntoView: true,
      });
      view.focus();
    },
    wrapSelection(before, after = before) {
      const view = editorRef.current;
      if (view === null) {
        return;
      }

      const selection = view.state.selection.main;
      const selectedText = view.state.sliceDoc(selection.from, selection.to);
      const insert = `${before}${selectedText || "text"}${after}`;
      const anchor = selection.from + before.length;
      const head = anchor + (selectedText || "text").length;

      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert },
        selection: EditorSelection.range(anchor, head),
        scrollIntoView: true,
      });
      view.focus();
    },
    block(prefix, placeholderText = "text") {
      const view = editorRef.current;
      if (view === null) {
        return;
      }

      const selection = view.state.selection.main;
      const selectedText =
        view.state.sliceDoc(selection.from, selection.to) || placeholderText;
      const lines = selectedText.split("\n").map((line) => `${prefix}${line}`);
      const insert = lines.join("\n");
      const anchor = selection.from + prefix.length;
      const head = anchor + selectedText.length;

      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert },
        selection: EditorSelection.range(anchor, head),
        scrollIntoView: true,
      });
      view.focus();
    },
    insertImage(markdownText) {
      const view = editorRef.current;
      if (view === null) {
        return;
      }

      const selection = view.state.selection.main;
      view.dispatch({
        changes: {
          from: selection.from,
          to: selection.to,
          insert: markdownText,
        },
        selection: { anchor: selection.from + markdownText.length },
        scrollIntoView: true,
      });
      view.focus();
    },
    getSelectionText() {
      const view = editorRef.current;
      if (view === null) {
        return "";
      }

      const selection = view.state.selection.main;
      return view.state.sliceDoc(selection.from, selection.to);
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

    const extensions: Extension[] = [
      lineNumbers(),
      drawSelection(),
      history(),
      markdown(),
      search(),
      syntaxHighlighting(defaultHighlightStyle),
      placeholder("Write Markdown..."),
      updateListener,
      imageDropHandlers,
      editableCompartment.of(EditorView.editable.of(true)),
      keymap.of([
        indentWithTab,
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
      ]),
      EditorView.lineWrapping,
      theme,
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
  }, [editableCompartment]);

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
    });
  }, [value]);

  return <div ref={hostRef} className="editor-host" />;
});
