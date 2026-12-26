import { syntaxTree } from "@codemirror/language";
import {
  blockSource,
  editBlockSource,
  fenceAt,
} from "../visual/extensions/blocks";
import { highlightedLines } from "../../../shared/markdown/extensions/index.js";
import {
  atomicBlocks,
  blockKeys,
  decorateBlocks,
} from "../visual/extensions/presentation";
import { panelSelection, selectPanel } from "../visual/extensions/groups";
import { StateField, type EditorState, type Range } from "@codemirror/state";
import {
  Decoration,
  type Decoration as DecorationType,
  type DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";

import {
  DESCRIPTION_CLOSE,
  DESCRIPTION_OPEN,
  hasDescription,
  hasTitle,
  resolveCodeCaptionRegion,
  TITLE_MARKER,
} from "./codeBlockOps";
import { codeSourceField, requestCodeSourceEffect } from "./codeBlockSource";
import {
  requestTableSourceEffect,
  tableSourceField,
  tryParseTable,
  TableWidget,
} from "./tables";
import {
  AnchorBadgeWidget,
  BulletWidget,
  buildImageWidget,
  CodeLanguageWidget,
  HardBreakWidget,
  HorizontalRuleWidget,
  OrderedMarkerWidget,
  TaskCheckboxWidget,
} from "./widgets";

const hide = Decoration.replace({});
const bullet = Decoration.replace({
  widget: new BulletWidget(),
  inclusive: true,
});
const hardBreak = Decoration.replace({ widget: new HardBreakWidget() });
const hrWidget = Decoration.replace({ widget: new HorizontalRuleWidget() });

const strongMark = Decoration.mark({ class: "cm-md-strong" });
const emMark = Decoration.mark({ class: "cm-md-em" });
const strikeMark = Decoration.mark({ class: "cm-md-strike" });
const codeMark = Decoration.mark({ class: "cm-md-inline-code" });
const quoteLine = Decoration.line({ class: "cm-md-quote" });
const codeLine = Decoration.line({ class: "cm-md-codeblock cm-md-code-body" });
const codeLastLine = Decoration.line({
  class: "cm-md-codeblock cm-md-code-body cm-md-code-last",
});
const codeTitleLine = Decoration.line({ class: "cm-md-code-title" });
const codeDescLine = Decoration.line({ class: "cm-md-code-desc" });
const hrLine = Decoration.line({ class: "cm-md-hr-line" });
const collapsedLine = Decoration.line({ class: "cm-md-collapsed" });
const headingLines = [1, 2, 3, 4, 5, 6].map((level) =>
  Decoration.line({ class: `cm-md-h${String(level)}` }),
);

const BR_PATTERN = /<br\s*\/?>/giu;
const ANCHOR_PATTERN = /\s*\{#([\p{L}][\p{L}\p{N}_:-]*)\}\s*$/u;
const TASK_PATTERN = /^(\s*)([-*+])\s+(\[[ xX]\])\s/u;
const ORDERED_PATTERN = /^(\s*)(\d+)\.\s/u;
const BULLET_PATTERN = /^(\s*)([-*+])\s+(?!\[[ xX]\])/u;
const HARD_BREAK_SPACE = / {2}$/u;
const HARD_BREAK_SLASH = /\\$/u;

export type LivePreviewOptions = {
  resolveImageSrc: (markdownSrc: string) => string;
};

function eatTrailingSpace(doc: EditorState["doc"], to: number): number {
  return doc.sliceString(to, to + 1) === " " ? to + 1 : to;
}

function conceal(
  deco: Range<DecorationType>[],
  from: number,
  to: number,
): void {
  if (to > from) {
    deco.push(hide.range(from, to));
  }
}

class DoneEditingTableWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(view: EditorView): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-md-table-done";
    button.textContent = "Done editing table";
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      view.dispatch({
        effects: requestTableSourceEffect.of(null),
      });
    });
    return button;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class DoneEditingCodeWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(view: EditorView): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-md-code-done";
    button.textContent = "Done editing code";
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      const from = view.state.field(codeSourceField);
      const fence = from === null ? undefined : fenceAt(view.state.doc, from);
      // Move the caret outside the lines the diagram is about to replace.
      const after =
        fence?.diagram && fence.closing
          ? Math.min(view.state.doc.length, fence.closing.to + 1)
          : undefined;
      view.dispatch({
        effects: [
          requestCodeSourceEffect.of(null),
          ...(after !== undefined && fence
            ? [EditorView.scrollIntoView(fence.opening.from, { y: "center" })]
            : []),
        ],
        ...(after === undefined ? {} : { selection: { anchor: after } }),
      });
    });
    return button;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/** Build stable WYSIWYG decorations for the full document (no selection reveal). */
export function buildDecorations(
  state: EditorState,
  options: LivePreviewOptions,
): DecorationSet {
  const deco: Range<DecorationType>[] = [];
  const rawLines = decorateBlocks(state, deco);
  const doc = state.doc;
  const tableSourceFrom = state.field(tableSourceField, false) ?? null;
  const codeSourceFrom = state.field(codeSourceField, false) ?? null;
  const tableLines = new Set<number>();
  const tree = syntaxTree(state);
  const codeLines = new Set<number>();
  tree.iterate({
    enter(node) {
      if (node.name === "FencedCode" || node.name === "CodeBlock") {
        const last = doc.lineAt(node.to).number;
        for (let n = doc.lineAt(node.from).number; n <= last; n++) {
          codeLines.add(n);
        }
        return false;
      }
      return undefined;
    },
  });

  for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
    if (codeLines.has(lineNumber) || rawLines.has(lineNumber)) continue;
    const line = doc.line(lineNumber);
    const trimmed = line.text.trim();
    if (
      trimmed === TITLE_MARKER ||
      trimmed === DESCRIPTION_OPEN ||
      trimmed === DESCRIPTION_CLOSE
    ) {
      conceal(deco, line.from, line.to);
      deco.push(collapsedLine.range(line.from));
    }
    const headingMatch = /^(#{1,6})\s/u.exec(line.text);
    if (headingMatch?.[1] !== undefined) {
      const level = headingMatch[1].length;
      const headingLine = headingLines[level - 1];
      if (headingLine !== undefined) {
        deco.push(headingLine.range(line.from));
      }
      const anchorMatch = ANCHOR_PATTERN.exec(line.text);
      if (anchorMatch?.[1] !== undefined) {
        const anchorFrom = line.from + anchorMatch.index;
        deco.push(
          Decoration.replace({
            widget: new AnchorBadgeWidget(anchorMatch[1]),
          }).range(anchorFrom, line.to),
        );
      }
    }

    const taskMatch = TASK_PATTERN.exec(line.text);
    if (taskMatch !== null) {
      const markerFrom =
        line.from +
        (taskMatch[1]?.length ?? 0) +
        (taskMatch[2]?.length ?? 0) +
        1;
      const markerTo = markerFrom + 3;
      const checked = (taskMatch[3] ?? "").toLowerCase() === "[x]";
      const listMarkEnd =
        line.from +
        (taskMatch[1]?.length ?? 0) +
        (taskMatch[2]?.length ?? 0) +
        1;
      conceal(deco, line.from + (taskMatch[1]?.length ?? 0), listMarkEnd);
      deco.push(
        Decoration.replace({
          widget: new TaskCheckboxWidget(checked, line.from),
        }).range(markerFrom, markerTo),
      );
    } else {
      const orderedMatch = ORDERED_PATTERN.exec(line.text);
      if (orderedMatch !== null) {
        // Replace "N. " (marker + trailing space) so widget width matches.
        const indentLen = orderedMatch[1]?.length ?? 0;
        const start = line.from + indentLen;
        const end = line.from + orderedMatch[0].length;
        deco.push(
          Decoration.replace({
            widget: new OrderedMarkerWidget(`${orderedMatch[2] ?? ""}.`),
          }).range(start, end),
        );
      } else {
        const bulletMatch = BULLET_PATTERN.exec(line.text);
        if (bulletMatch !== null) {
          // Replace "- " / "* " / "+ " including the trailing space so selection skips the marker.
          const start = line.from + (bulletMatch[1]?.length ?? 0);
          const end = line.from + bulletMatch[0].length;
          deco.push(bullet.range(start, end));
        }
      }
    }

    if (HARD_BREAK_SPACE.test(line.text) || HARD_BREAK_SLASH.test(line.text)) {
      const breakFrom = HARD_BREAK_SLASH.test(line.text)
        ? line.to - 1
        : line.to - 2;
      if (breakFrom >= line.from) {
        deco.push(hardBreak.range(breakFrom, line.to));
      }
    }

    BR_PATTERN.lastIndex = 0;
    let brMatch: RegExpExecArray | null;
    while ((brMatch = BR_PATTERN.exec(line.text)) !== null) {
      const start = line.from + brMatch.index;
      const end = start + brMatch[0].length;
      deco.push(hardBreak.range(start, end));
    }

    if (line.text.includes("|") && !/^\s*```/u.test(line.text)) {
      const parsed = tryParseTable(doc, line.number);
      if (parsed !== null) {
        const last = doc.lineAt(parsed.to).number;
        for (let n = lineNumber; n <= last; n++) tableLines.add(n);
        lineNumber = last;
        const editingSource =
          tableSourceFrom !== null &&
          tableSourceFrom >= parsed.from &&
          tableSourceFrom <= parsed.to;
        if (editingSource) {
          deco.push(
            Decoration.widget({
              widget: new DoneEditingTableWidget(),
              side: -1,
              block: true,
            }).range(parsed.from),
          );
        } else {
          deco.push(
            Decoration.replace({
              widget: new TableWidget(parsed, options.resolveImageSrc),
              block: true,
            }).range(parsed.from, parsed.to),
          );
        }
      }
    }
  }

  tree.iterate({
    enter: (node) => {
      const name = node.name;
      if (
        name !== "Document" &&
        rawLines.has(doc.lineAt(node.from).number) &&
        rawLines.has(doc.lineAt(node.to).number) &&
        (doc.lineAt(node.from).number === doc.lineAt(node.to).number ||
          name === "FencedCode")
      )
        return false;
      if (
        name !== "Document" &&
        tableLines.size &&
        tableLines.has(doc.lineAt(node.from).number)
      ) {
        return false;
      }
      switch (name) {
        case "HeaderMark": {
          conceal(deco, node.from, eatTrailingSpace(doc, node.to));
          break;
        }
        case "EmphasisMark":
        case "CodeMark":
        case "StrikethroughMark":
        case "QuoteMark": {
          conceal(deco, node.from, node.to);
          break;
        }
        case "StrongEmphasis":
          deco.push(strongMark.range(node.from, node.to));
          break;
        case "Emphasis":
          deco.push(emMark.range(node.from, node.to));
          break;
        case "Strikethrough":
          deco.push(strikeMark.range(node.from, node.to));
          break;
        case "InlineCode":
          deco.push(codeMark.range(node.from, node.to));
          break;
        case "Link": {
          if (/^\[\s*\]\(/u.test(doc.sliceString(node.from, node.to)))
            return false;
          const [open, close, destination, end] =
            node.node.getChildren("LinkMark");
          const inline = open && close && destination && end;
          if (inline) {
            // One hidden suffix prevents End from landing between "](" and the URL.
            conceal(deco, open.from, open.to);
            conceal(deco, close.from, end.to);
          }
          deco.push(
            Decoration.mark({
              class: "cm-md-link",
              attributes: inline ? { "data-link-from": String(node.from) } : {},
            }).range(node.from, node.to),
          );
          break;
        }
        case "Image": {
          const raw = doc.sliceString(node.from, node.to);
          const match = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/u.exec(
            raw,
          );
          if (match !== null) {
            deco.push(
              Decoration.replace({
                widget: buildImageWidget(
                  match[1] ?? "",
                  match[2] ?? "",
                  node.from,
                  node.to,
                  options.resolveImageSrc,
                ),
                block: true,
              }).range(node.from, node.to),
            );
          }
          break;
        }
        case "Blockquote": {
          let pos = node.from;
          while (pos <= node.to && pos <= doc.length) {
            const line = doc.lineAt(pos);
            deco.push(quoteLine.range(line.from));
            if (line.number >= doc.lines || line.to >= node.to) {
              break;
            }
            pos = line.to + 1;
          }
          break;
        }
        case "HorizontalRule": {
          deco.push(hrLine.range(doc.lineAt(node.from).from));
          deco.push(hrWidget.range(node.from, node.to));
          break;
        }
        case "FencedCode": {
          const fence = fenceAt(doc, node.from);
          const highlighted = fence ? highlightedLines(fence) : undefined;
          const region = resolveCodeCaptionRegion(doc, node.from);
          if (region !== null) {
            if (region.titleFromLine !== null && region.titleToLine !== null) {
              for (
                let n = region.titleFromLine;
                n <= region.titleToLine;
                n += 1
              ) {
                deco.push(codeTitleLine.range(doc.line(n).from));
              }
            }
            if (
              region.descriptionFromLine !== null &&
              region.descriptionToLine !== null
            ) {
              for (
                let n = region.descriptionFromLine;
                n <= region.descriptionToLine;
                n += 1
              ) {
                deco.push(codeDescLine.range(doc.line(n).from));
              }
            }
          }
          const editingSource =
            codeSourceFrom !== null &&
            codeSourceFrom >= node.from &&
            codeSourceFrom <= node.to;
          if (editingSource) {
            deco.push(
              Decoration.widget({
                widget: new DoneEditingCodeWidget(),
                side: -1,
                block: true,
              }).range(node.from),
            );
            return false;
          }
          if (fence?.diagram) {
            deco.push(
              Decoration.replace({
                block: true,
                widget: new CodeLanguageWidget(
                  "mermaid",
                  node.from,
                  fence.opening.to,
                  node.from,
                  node.to,
                  region !== null && hasTitle(region),
                  region !== null && hasDescription(region),
                  fence.title,
                  fence.node.value,
                ),
              }).range(node.from, node.to),
            );
            return false;
          }
          const fenceLines: number[] = [];
          let pos = node.from;
          while (pos <= node.to && pos <= doc.length) {
            const line = doc.lineAt(pos);
            fenceLines.push(line.number);
            if (line.number >= doc.lines || line.to >= node.to) {
              break;
            }
            pos = line.to + 1;
          }
          const lastLineNumber = fenceLines[fenceLines.length - 1];
          const lastLineText =
            lastLineNumber === undefined ? "" : doc.line(lastLineNumber).text;
          const closingFenceCollapsed = fence
            ? !!fence.closing
            : /^(?:```+|~~~+)\s*$/u.test(lastLineText);
          const visualLastIndex = closingFenceCollapsed
            ? fenceLines.length - 2
            : fenceLines.length - 1;
          for (let index = 0; index < fenceLines.length; index += 1) {
            const lineNumber = fenceLines[index];
            if (lineNumber === undefined) {
              continue;
            }
            const line = doc.line(lineNumber);
            const isFirst = index === 0;
            if (isFirst) {
              const info = /^(?:```+|~~~+)(\S*)/u.exec(line.text);
              const language = fence?.node.lang ?? info?.[1] ?? "";
              if (/^\s*(?:```+|~~~+)/u.test(line.text)) {
                deco.push(
                  Decoration.replace({
                    block: true,
                    widget: new CodeLanguageWidget(
                      language,
                      line.from,
                      line.to,
                      node.from,
                      node.to,
                      region !== null && hasTitle(region),
                      region !== null && hasDescription(region),
                      fence?.title,
                    ),
                  }).range(line.from, line.to),
                );
              }
              continue;
            }
            if (index === fenceLines.length - 1 && closingFenceCollapsed) {
              conceal(deco, line.from, line.to);
              deco.push(collapsedLine.range(line.from));
              continue;
            }
            if (fence) {
              const attributes: Record<string, string> = {};
              if (fence.lineNumbers) {
                attributes["data-line"] = String(fence.start + index - 1);
                attributes.style =
                  "--ld-digits:" +
                  String(String(fence.start + fence.lines - 1).length);
              }
              const classes = [fence.wrap ? "ld-code-wrap" : "cm-md-no-wrap"];
              if (highlighted?.has(index)) classes.push("ld-code-highlight");
              deco.push(
                Decoration.line({ class: classes.join(" "), attributes }).range(
                  line.from,
                ),
              );
            }
            if (index === visualLastIndex) {
              deco.push(codeLastLine.range(line.from));
            } else {
              deco.push(codeLine.range(line.from));
            }
          }
          return false;
        }
        default:
          break;
      }
      return undefined;
    },
  });

  return Decoration.set(deco, true);
}

export function createLivePreview(options: LivePreviewOptions) {
  const diagramRanges = new WeakMap<DecorationSet, DecorationSet>();
  const decorationsField = StateField.define<DecorationSet>({
    create(state) {
      return buildDecorations(state, options);
    },
    update(deco, transaction) {
      const sourceChanged = transaction.effects.some(
        (effect) =>
          effect.is(requestTableSourceEffect) ||
          effect.is(editBlockSource) ||
          effect.is(selectPanel) ||
          effect.is(requestCodeSourceEffect),
      );
      if (transaction.docChanged || sourceChanged) {
        return buildDecorations(transaction.state, options);
      }
      return deco;
    },
    provide: (field) => [
      EditorView.decorations.from(field),
      EditorView.atomicRanges.of((view) => {
        const all = view.state.field(field);
        const cached = diagramRanges.get(all);
        if (cached) return cached;
        const atoms: Range<DecorationType>[] = [];
        all.between(0, view.state.doc.length, (from, _to, value) => {
          const { widget } = value.spec as { widget?: WidgetType };
          if (
            widget instanceof CodeLanguageWidget &&
            widget.diagramSource !== undefined
          )
            atoms.push(Decoration.replace({}).range(from, widget.blockTo));
        });
        const ranges = Decoration.set(atoms, true);
        diagramRanges.set(all, ranges);
        return ranges;
      }),
    ],
  });

  return [
    tableSourceField,
    codeSourceField,
    blockSource,
    panelSelection,
    decorationsField,
    atomicBlocks,
    blockKeys,
  ];
}
