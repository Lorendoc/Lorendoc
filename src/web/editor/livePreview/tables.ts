import { isolateHistory } from "@codemirror/commands";
import { StateEffect, StateField } from "@codemirror/state";
import { WidgetType, type EditorView } from "@codemirror/view";

import { MENU_ICONS } from "../ui/menu";
import { renderInlineMarkdown } from "./cellInline";
import { inlineEdit } from "../commands/inline";
import { getFocusedTableCell, setFocusedTableCell } from "./tableFocus";
import {
  applyTsvPaste,
  createEmptyTable,
  deleteColumn,
  deleteRow,
  duplicateColumn,
  duplicateRow,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  setCell,
  setColumnAlignment,
  tableToTsv,
  type ColumnAlignment,
  type TableModel,
} from "./tableOps";

export interface ParsedTable extends TableModel {
  from: number;
  to: number;
}

function splitRow(line: string): string[] {
  let body = line.trim();
  if (body.startsWith("|")) {
    body = body.slice(1);
  }
  if (body.endsWith("|")) {
    body = body.slice(0, -1);
  }
  const cells: string[] = [];
  let current = "";
  let escaped = false;
  for (const char of body) {
    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      current += char;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function parseAlignment(cell: string): ColumnAlignment {
  const trimmed = cell.trim();
  if (!/^:?-+:?$/u.test(trimmed)) {
    return null;
  }
  const left = trimmed.startsWith(":");
  const right = trimmed.endsWith(":");
  if (left && right) {
    return "center";
  }
  if (right) {
    return "right";
  }
  if (left) {
    return "left";
  }
  return null;
}

export function tryParseTable(
  doc: {
    line: (n: number) => {
      from: number;
      to: number;
      text: string;
      number: number;
    };
    lines: number;
  },
  startLineNumber: number,
): ParsedTable | null {
  if (startLineNumber + 1 > doc.lines) {
    return null;
  }
  const headerLine = doc.line(startLineNumber);
  const sepLine = doc.line(startLineNumber + 1);
  if (!headerLine.text.includes("|") || !sepLine.text.includes("|")) {
    return null;
  }
  const header = splitRow(headerLine.text);
  const sepCells = splitRow(sepLine.text);
  if (header.length === 0 || sepCells.length !== header.length) {
    return null;
  }
  if (!sepCells.every((cell) => /^:?-+:?$/u.test(cell.trim()))) {
    return null;
  }
  const alignments = sepCells.map(parseAlignment);
  const rows: string[][] = [];
  let endLine = startLineNumber + 1;
  for (let n = startLineNumber + 2; n <= doc.lines; n += 1) {
    const line = doc.line(n);
    if (!line.text.includes("|") || line.text.trim().length === 0) {
      break;
    }
    rows.push(splitRow(line.text));
    endLine = n;
  }
  return {
    from: headerLine.from,
    to: doc.line(endLine).to,
    header,
    alignments,
    rows,
  };
}

function escapeCell(value: string): string {
  return value.replace(/(\\*)\|/gu, (match, slashes: string) =>
    slashes.length % 2 === 0 ? slashes + "\\|" : match,
  );
}

function alignmentSep(alignment: ColumnAlignment): string {
  switch (alignment) {
    case "left":
      return ":---";
    case "right":
      return "---:";
    case "center":
      return ":---:";
    default:
      return "---";
  }
}

export function serializeTable(table: TableModel): string {
  const width = Math.max(
    table.header.length,
    ...table.rows.map((row) => row.length),
    table.alignments.length,
    1,
  );
  const pad = (cells: string[]): string[] => {
    const next = cells.slice(0, width);
    while (next.length < width) {
      next.push("");
    }
    return next;
  };
  const header = pad(table.header).map(escapeCell);
  const alignments = Array.from({ length: width }, (_, index) =>
    alignmentSep(table.alignments[index] ?? null),
  );
  const rows = table.rows.map((row) => pad(row).map(escapeCell));
  return [
    `| ${header.join(" | ")} |`,
    `| ${alignments.join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`),
  ].join("\n");
}

export function buildTableMarkdown(cols: number, bodyRows: number): string {
  return serializeTable(createEmptyTable(cols, bodyRows));
}

export const requestTableSourceEffect = StateEffect.define<number | null>();

export const tableSourceField = StateField.define<number | null>({
  create() {
    return null;
  },
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(requestTableSourceEffect)) {
        return effect.value;
      }
    }
    return value === null ? null : transaction.changes.mapPos(value);
  },
});

type CellRef = {
  kind: "header" | "body";
  row: number;
  col: number;
  el: HTMLElement;
  markdown: string;
};

function closeMenus(root: HTMLElement): void {
  const tableFrom = root.dataset.tableFrom;
  root.querySelectorAll(".cm-md-table-menu").forEach((node) => {
    node.remove();
  });
  document.querySelectorAll(".cm-md-table-menu.is-floating").forEach((node) => {
    if (
      !(node instanceof HTMLElement) ||
      tableFrom === undefined ||
      node.dataset.tableFrom === tableFrom
    ) {
      node.remove();
    }
  });
}

function positionFloatingMenu(menu: HTMLElement, anchor: HTMLElement): void {
  const anchorRect = anchor.getBoundingClientRect();
  const margin = 8;
  menu.style.left = `${String(anchorRect.left)}px`;
  menu.style.top = `${String(anchorRect.bottom + 4)}px`;
  const menuRect = menu.getBoundingClientRect();
  let left = anchorRect.left;
  let top = anchorRect.bottom + 4;
  if (top + menuRect.height > window.innerHeight - margin) {
    top = Math.max(margin, anchorRect.top - menuRect.height - 4);
  }
  if (left + menuRect.width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - menuRect.width - margin);
  }
  if (left < margin) {
    left = margin;
  }
  menu.style.left = `${String(left)}px`;
  menu.style.top = `${String(top)}px`;
}

function menuItem(
  label: string,
  onClick: () => void,
  options?: { danger?: boolean; icon?: string },
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `cm-md-table-menu-item ld-menu-item${options?.danger === true ? " is-danger" : ""}`;
  if (options?.icon !== undefined && options.icon.length > 0) {
    const icon = document.createElement("span");
    icon.className = "ld-menu-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = options.icon;
    button.append(icon);
  }
  const text = document.createElement("span");
  text.className = "ld-menu-label";
  text.textContent = label;
  button.append(text);
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onClick();
  });
  return button;
}

// Reuse the focused contentEditable only for its own synchronous edit.
const editingTables = new WeakMap<HTMLElement, ParsedTable>();
const tableObservers = new WeakMap<HTMLElement, ResizeObserver>();

function cellSelection(el: HTMLElement): { from: number; to: number } | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!el.contains(range.commonAncestorContainer)) return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(el);
  prefix.setEnd(range.startContainer, range.startOffset);
  const from = prefix.toString().length;
  return { from, to: from + range.toString().length };
}

export class TableWidget extends WidgetType {
  constructor(
    readonly table: ParsedTable,
    readonly resolveImageSrc: (src: string) => string = (src) => src,
  ) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return (
      other.table.from === this.table.from &&
      other.table.to === this.table.to &&
      serializeTable(other.table) === serializeTable(this.table)
    );
  }

  override updateDOM(dom: HTMLElement): boolean {
    const pending = editingTables.get(dom);
    // The parser trims cell padding, including a space just typed by the user.
    return pending?.from === this.table.from && pending.to === this.table.to;
  }

  override destroy(dom: HTMLElement): void {
    tableObservers.get(dom)?.disconnect();
    tableObservers.delete(dom);
    if (getFocusedTableCell()?.element.closest(".cm-md-table-wrap") === dom) {
      setFocusedTableCell(null);
    }
  }

  override toDOM(view: EditorView): HTMLElement {
    let table = this.table;
    const wrap = document.createElement("div");
    wrap.className = "cm-md-table-wrap";
    wrap.contentEditable = "false";
    wrap.tabIndex = 0;
    wrap.dataset.tableFrom = String(this.table.from);

    const chrome = document.createElement("div");
    chrome.className = "cm-md-table-chrome";

    const colHandles = document.createElement("div");
    colHandles.className = "cm-md-table-col-handles";

    const rowHandles = document.createElement("div");
    rowHandles.className = "cm-md-table-row-handles";

    const tableEl = document.createElement("table");
    tableEl.className = "cm-md-table";

    const cells: CellRef[] = [];
    let selectedCol: number | null = null;
    let selectedRow: number | null = null;
    let activeCell: CellRef | null = null;
    let startCellHistory = true;

    const model = (): TableModel => ({
      header: [...table.header],
      alignments: [...table.alignments],
      rows: table.rows.map((row) => [...row]),
    });

    const applyModel = (next: TableModel | null, editing = false): void => {
      if (next === null || !view.dom.contains(wrap)) {
        return;
      }
      const insert = serializeTable(next);
      if (insert === serializeTable(table)) {
        return;
      }
      const { from, to } = table;
      if (editing) {
        table = { ...next, from, to: from + insert.length };
        editingTables.set(wrap, table);
      }
      try {
        view.dispatch({
          changes: { from, to, insert },
          annotations:
            startCellHistory || !editing ? [isolateHistory.of("before")] : [],
        });
        startCellHistory = false;
      } finally {
        editingTables.delete(wrap);
      }
    };

    const highlight = (): void => {
      tableEl
        .querySelectorAll(".is-col-selected, .is-row-selected, .is-active")
        .forEach((el) => {
          el.classList.remove(
            "is-col-selected",
            "is-row-selected",
            "is-active",
          );
        });
      colHandles.querySelectorAll(".is-active").forEach((el) => {
        el.classList.remove("is-active");
      });
      rowHandles.querySelectorAll(".is-active").forEach((el) => {
        el.classList.remove("is-active");
      });
      if (selectedCol !== null) {
        tableEl
          .querySelectorAll(`[data-col="${String(selectedCol)}"]`)
          .forEach((el) => {
            el.classList.add("is-col-selected");
          });
        colHandles
          .querySelector(`[data-col="${String(selectedCol)}"]`)
          ?.classList.add("is-active");
      }
      if (selectedRow !== null) {
        tableEl
          .querySelectorAll(`[data-row="${String(selectedRow)}"]`)
          .forEach((el) => {
            el.classList.add("is-row-selected");
          });
        rowHandles
          .querySelector(`[data-row="${String(selectedRow)}"]`)
          ?.classList.add("is-active");
      }
      if (activeCell !== null) {
        activeCell.el.classList.add("is-active");
      }
    };

    const syncDraftFromDom = (cell: CellRef): void => {
      cell.markdown = cell.el.innerText.replace(/\n$/u, "");
    };

    const showMarkdownDraft = (
      cell: CellRef,
      from?: number,
      to = from,
    ): void => {
      if (cell.el.textContent !== cell.markdown || cell.el.childElementCount) {
        cell.el.textContent = cell.markdown;
      }
      const text = cell.el.firstChild;
      if (text && from !== undefined && to !== undefined) {
        const range = document.createRange();
        range.setStart(text, from);
        range.setEnd(text, to);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    };

    const showRendered = (cell: CellRef): void => {
      cell.el.replaceChildren();
      cell.el.append(renderInlineMarkdown(cell.markdown, this.resolveImageSrc));
    };

    const focusCell = (cell: CellRef): void => {
      startCellHistory = true;
      if (activeCell !== null && activeCell !== cell) {
        syncDraftFromDom(activeCell);
        showRendered(activeCell);
      }
      activeCell = cell;
      // Only outline the active cell on focus; row/column highlights come from handles.
      selectedCol = null;
      selectedRow = null;
      highlight();
      showMarkdownDraft(cell);
      cell.el.focus();
      const selection = window.getSelection();
      if (selection !== null) {
        const range = document.createRange();
        range.selectNodeContents(cell.el);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setFocusedTableCell({
        element: cell.el,
        view,
        tableFrom: this.table.from,
        get tableTo() {
          return table.to;
        },
        kind: cell.kind,
        row: cell.row,
        col: cell.col,
        getMarkdown: () => {
          syncDraftFromDom(cell);
          return cell.markdown;
        },
        wrapSelection: (before, after = before) => {
          syncDraftFromDom(cell);
          const range = cellSelection(cell.el);
          const selected = range && range.from !== range.to;
          const from = selected ? range.from : 0;
          const to = selected ? range.to : cell.markdown.length;
          const edit = inlineEdit(cell.markdown, from, to, before, after);
          cell.markdown =
            cell.markdown.slice(0, edit.from) +
            edit.insert +
            cell.markdown.slice(edit.to);
          showMarkdownDraft(cell, edit.anchor, edit.head);
        },
        captureInsertion: () => {
          syncDraftFromDom(cell);
          const range = cellSelection(cell.el);
          const value = cell.markdown;
          const from = range?.from ?? value.length;
          const to = range?.to ?? from;
          return {
            text: value.slice(from, to),
            insert(markdown) {
              if (!view.dom.contains(wrap) || cell.markdown !== value) return;
              const next =
                value.slice(0, from) + markdown.trim() + value.slice(to);
              applyModel(setCell(model(), cell.kind, cell.row, cell.col, next));
            },
          };
        },
        commit: () => {
          syncDraftFromDom(cell);
          applyModel(
            setCell(model(), cell.kind, cell.row, cell.col, cell.markdown),
            true,
          );
        },
      });
    };

    const commitActive = (): void => {
      if (activeCell === null) {
        return;
      }
      syncDraftFromDom(activeCell);
      applyModel(
        setCell(
          model(),
          activeCell.kind,
          activeCell.row,
          activeCell.col,
          activeCell.markdown,
        ),
        true,
      );
    };

    const openMenu = (
      anchor: HTMLElement,
      items: Array<
        | {
            label: string;
            danger?: boolean;
            icon?: string;
            run: () => void;
          }
        | { kind: "separator" }
      >,
    ): void => {
      closeMenus(wrap);
      const menu = document.createElement("div");
      menu.className = "cm-md-table-menu ld-menu is-floating";
      menu.setAttribute("role", "menu");
      menu.dataset.tableFrom = String(this.table.from);
      for (const item of items) {
        if ("kind" in item) {
          const sep = document.createElement("div");
          sep.className = "ld-menu-separator cm-md-table-menu-separator";
          sep.setAttribute("role", "separator");
          menu.append(sep);
          continue;
        }
        if (!("run" in item)) {
          continue;
        }
        const options: { danger?: boolean; icon?: string } = {};
        if (item.danger === true) {
          options.danger = true;
        }
        if (item.icon !== undefined) {
          options.icon = item.icon;
        }
        menu.append(
          menuItem(
            item.label,
            () => {
              closeMenus(wrap);
              item.run();
            },
            options,
          ),
        );
      }
      document.body.append(menu);
      positionFloatingMenu(menu, anchor);

      const dismiss = (): void => {
        closeMenus(wrap);
        window.removeEventListener("resize", dismiss);
        view.scrollDOM.removeEventListener("scroll", dismiss);
        wrap.removeEventListener("scroll", dismiss);
      };
      window.addEventListener("resize", dismiss);
      view.scrollDOM.addEventListener("scroll", dismiss, { passive: true });
      wrap.addEventListener("scroll", dismiss, { passive: true });
      window.setTimeout(() => {
        const onPointerDown = (event: PointerEvent): void => {
          if (
            event.target instanceof Node &&
            !menu.contains(event.target) &&
            !anchor.contains(event.target)
          ) {
            dismiss();
            window.removeEventListener("pointerdown", onPointerDown, true);
          }
        };
        window.addEventListener("pointerdown", onPointerDown, true);
      }, 0);
    };

    // Column handles (+ light drag-and-drop reorder)
    for (let col = 0; col < this.table.header.length; col += 1) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "cm-md-table-handle cm-md-table-col-handle";
      handle.dataset.col = String(col);
      handle.draggable = true;
      handle.setAttribute("aria-label", `Column ${String(col + 1)} options`);
      handle.textContent = "···";
      handle.addEventListener("mousedown", (event) => {
        event.stopPropagation();
      });
      handle.addEventListener("dragstart", (event) => {
        event.dataTransfer?.setData("text/lorendoc-col", String(col));
        selectedCol = col;
        highlight();
      });
      handle.addEventListener("dragover", (event) => {
        event.preventDefault();
      });
      handle.addEventListener("drop", (event) => {
        event.preventDefault();
        const raw = event.dataTransfer?.getData("text/lorendoc-col") ?? "";
        const fromCol = Number(raw);
        if (!Number.isFinite(fromCol) || fromCol === col) {
          return;
        }
        let next = model();
        const step = fromCol < col ? 1 : -1;
        for (let index = fromCol; index !== col; index += step) {
          next = moveColumn(next, index, step);
        }
        applyModel(next);
      });
      handle.addEventListener("click", (event) => {
        event.preventDefault();
        selectedCol = col;
        selectedRow = null;
        highlight();
        openMenu(handle, [
          {
            label: "Insert column left",
            icon: MENU_ICONS.insertLeft,
            run: () => {
              applyModel(insertColumn(model(), col, "left"));
            },
          },
          {
            label: "Insert column right",
            icon: MENU_ICONS.insertRight,
            run: () => {
              applyModel(insertColumn(model(), col, "right"));
            },
          },
          {
            label: "Duplicate column",
            icon: MENU_ICONS.duplicate,
            run: () => {
              applyModel(duplicateColumn(model(), col));
            },
          },
          { kind: "separator" },
          {
            label: "Move column left",
            icon: MENU_ICONS.moveLeft,
            run: () => {
              applyModel(moveColumn(model(), col, -1));
            },
          },
          {
            label: "Move column right",
            icon: MENU_ICONS.moveRight,
            run: () => {
              applyModel(moveColumn(model(), col, 1));
            },
          },
          { kind: "separator" },
          {
            label: "Align left",
            icon: MENU_ICONS.alignLeft,
            run: () => {
              applyModel(setColumnAlignment(model(), col, "left"));
            },
          },
          {
            label: "Align center",
            icon: MENU_ICONS.alignCenter,
            run: () => {
              applyModel(setColumnAlignment(model(), col, "center"));
            },
          },
          {
            label: "Align right",
            icon: MENU_ICONS.alignRight,
            run: () => {
              applyModel(setColumnAlignment(model(), col, "right"));
            },
          },
          { kind: "separator" },
          {
            label: "Delete column",
            icon: MENU_ICONS.trash,
            danger: true,
            run: () => {
              applyModel(deleteColumn(model(), col));
            },
          },
        ]);
      });
      colHandles.append(handle);
    }

    // Header row handle (for table menu) + body row handles
    const corner = document.createElement("button");
    corner.type = "button";
    corner.className = "cm-md-table-handle cm-md-table-corner";
    corner.setAttribute("aria-label", "Table options");
    corner.textContent = "⊞";
    corner.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    corner.addEventListener("click", (event) => {
      event.preventDefault();
      openMenu(corner, [
        {
          label: "Select table",
          icon: MENU_ICONS.select,
          run: () => {
            selectedCol = null;
            selectedRow = null;
            tableEl.classList.add("is-table-selected");
            highlight();
          },
        },
        {
          label: "Copy table",
          icon: MENU_ICONS.copy,
          run: () => {
            void navigator.clipboard.writeText(tableToTsv(model()));
          },
        },
        {
          label: "Duplicate table",
          icon: MENU_ICONS.duplicate,
          run: () => {
            const block = `${serializeTable(model())}\n\n${serializeTable(model())}`;
            view.dispatch({
              changes: { from: table.from, to: table.to, insert: block },
            });
          },
        },
        {
          label: "Edit Markdown",
          icon: MENU_ICONS.markdown,
          run: () => {
            view.dispatch({
              selection: { anchor: this.table.from },
              effects: requestTableSourceEffect.of(this.table.from),
            });
            view.focus();
          },
        },
        { kind: "separator" },
        {
          label: "Delete table",
          icon: MENU_ICONS.trash,
          danger: true,
          run: () => {
            view.dispatch({
              changes: { from: table.from, to: table.to, insert: "" },
            });
          },
        },
      ]);
    });

    const headerRowHandle = document.createElement("button");
    headerRowHandle.type = "button";
    headerRowHandle.className = "cm-md-table-handle cm-md-table-row-handle";
    headerRowHandle.dataset.row = "-1";
    headerRowHandle.setAttribute("aria-label", "Header row options");
    headerRowHandle.textContent = "···";
    headerRowHandle.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    headerRowHandle.addEventListener("click", (event) => {
      event.preventDefault();
      selectedRow = -1;
      highlight();
      openMenu(headerRowHandle, [
        {
          label: "Insert row below",
          icon: MENU_ICONS.insertBelow,
          run: () => {
            applyModel(insertRow(model(), 0, "above"));
          },
        },
      ]);
    });

    rowHandles.append(corner, headerRowHandle);
    for (let row = 0; row < this.table.rows.length; row += 1) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "cm-md-table-handle cm-md-table-row-handle";
      handle.dataset.row = String(row);
      handle.setAttribute("aria-label", `Row ${String(row + 1)} options`);
      handle.textContent = "···";
      handle.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      handle.addEventListener("click", (event) => {
        event.preventDefault();
        selectedRow = row;
        selectedCol = null;
        highlight();
        openMenu(handle, [
          {
            label: "Insert row above",
            icon: MENU_ICONS.insertAbove,
            run: () => {
              applyModel(insertRow(model(), row, "above"));
            },
          },
          {
            label: "Insert row below",
            icon: MENU_ICONS.insertBelow,
            run: () => {
              applyModel(insertRow(model(), row, "below"));
            },
          },
          {
            label: "Duplicate row",
            icon: MENU_ICONS.duplicate,
            run: () => {
              applyModel(duplicateRow(model(), row));
            },
          },
          { kind: "separator" },
          {
            label: "Move row up",
            icon: MENU_ICONS.moveUp,
            run: () => {
              applyModel(moveRow(model(), row, -1));
            },
          },
          {
            label: "Move row down",
            icon: MENU_ICONS.moveDown,
            run: () => {
              applyModel(moveRow(model(), row, 1));
            },
          },
          { kind: "separator" },
          {
            label: "Delete row",
            icon: MENU_ICONS.trash,
            danger: true,
            run: () => {
              applyModel(deleteRow(model(), row));
            },
          },
        ]);
      });
      rowHandles.append(handle);
    }

    const bindCell = (
      el: HTMLElement,
      kind: "header" | "body",
      row: number,
      col: number,
      markdown: string,
    ): void => {
      el.className = kind === "header" ? "cm-md-table-th" : "cm-md-table-td";
      el.dataset.col = String(col);
      el.dataset.row = String(kind === "header" ? -1 : row);
      el.contentEditable = "true";
      el.spellcheck = false;
      const alignment = this.table.alignments[col];
      if (alignment !== null && alignment !== undefined) {
        el.style.textAlign = alignment;
      }
      el.append(renderInlineMarkdown(markdown, this.resolveImageSrc));
      const ref: CellRef = { kind, row, col, el, markdown };
      cells.push(ref);

      el.addEventListener("focus", () => {
        focusCell(ref);
      });
      el.addEventListener("input", commitActive);
      el.addEventListener("blur", () => {
        window.setTimeout(() => {
          if (
            view.dom.contains(wrap) &&
            !wrap.contains(document.activeElement)
          ) {
            if (getFocusedTableCell()?.element === el) {
              commitActive();
              showRendered(ref);
              activeCell = null;
              highlight();
              setFocusedTableCell(null);
            }
            closeMenus(wrap);
          }
        }, 0);
      });
      el.addEventListener("keydown", (event) => {
        const focused = getFocusedTableCell();
        if ((event.ctrlKey || event.metaKey) && focused?.element === el) {
          const key = event.key.toLowerCase();
          const marker = event.shiftKey
            ? key === "x"
              ? "~~"
              : undefined
            : key === "b"
              ? "**"
              : key === "i"
                ? "*"
                : undefined;
          if (marker) {
            event.preventDefault();
            event.stopPropagation();
            focused.wrapSelection(marker);
            focused.commit();
            return;
          }
        }
        if (event.key === "Escape") {
          event.preventDefault();
          closeMenus(wrap);
          el.blur();
          view.focus();
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          commitActive();
          el.blur();
          return;
        }
        if (event.key === "Tab") {
          const index = cells.indexOf(ref);
          if (event.shiftKey && index === 0) return;
          event.preventDefault();
          commitActive();
          const nextIndex = event.shiftKey ? index - 1 : index + 1;
          const nextCell = cells[nextIndex];
          if (nextCell !== undefined) {
            nextCell.el.focus();
            return;
          }
          if (!event.shiftKey && nextIndex >= cells.length) {
            const next = insertRow(
              model(),
              this.table.rows.length - 1,
              "below",
            );
            applyModel(next);
            view.dom
              .querySelector<HTMLElement>(
                `[data-table-from="${String(table.from)}"] td[data-row="${String(table.rows.length)}"][data-col="0"]`,
              )
              ?.focus();
          }
          return;
        }
      });
      el.addEventListener("paste", (event) => {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (!text.includes("\t") && !text.includes("\n")) {
          return;
        }
        event.preventDefault();
        commitActive();
        const startRow = kind === "header" ? -1 : row;
        applyModel(applyTsvPaste(model(), startRow, col, text));
      });
    };

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (let col = 0; col < this.table.header.length; col += 1) {
      const th = document.createElement("th");
      bindCell(th, "header", 0, col, this.table.header[col] ?? "");
      headRow.append(th);
    }
    thead.append(headRow);
    tableEl.append(thead);

    const tbody = document.createElement("tbody");
    for (let row = 0; row < this.table.rows.length; row += 1) {
      const tr = document.createElement("tr");
      for (let col = 0; col < this.table.header.length; col += 1) {
        const td = document.createElement("td");
        bindCell(td, "body", row, col, this.table.rows[row]?.[col] ?? "");
        tr.append(td);
      }
      tbody.append(tr);
    }
    tableEl.append(tbody);

    const addCol = document.createElement("button");
    addCol.type = "button";
    addCol.className = "cm-md-table-add-col";
    addCol.setAttribute("aria-label", "Add column");
    addCol.textContent = "+";
    addCol.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    addCol.addEventListener("click", (event) => {
      event.preventDefault();
      applyModel(insertColumn(model(), this.table.header.length - 1, "right"));
    });

    const addRow = document.createElement("button");
    addRow.type = "button";
    addRow.className = "cm-md-table-add-row";
    addRow.setAttribute("aria-label", "Add row");
    addRow.textContent = "+";
    addRow.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    addRow.addEventListener("click", (event) => {
      event.preventDefault();
      applyModel(
        insertRow(model(), Math.max(0, this.table.rows.length - 1), "below"),
      );
    });

    chrome.append(colHandles, rowHandles, tableEl, addCol, addRow);
    wrap.append(chrome);

    // Measure the browser's auto-sized tracks, including wrapped rows and images.
    const columns = Array.from(headRow.children);
    const rows = [headRow, ...Array.from(tbody.children)];
    const observer = new ResizeObserver(() => {
      colHandles.style.gridTemplateColumns = columns
        .map((cell) => String(cell.getBoundingClientRect().width) + "px")
        .join(" ");
      rowHandles.style.gridTemplateRows = rows
        .map((row) => String(row.getBoundingClientRect().height) + "px")
        .join(" ");
    });
    for (const element of [...columns, ...rows]) observer.observe(element);
    tableObservers.set(wrap, observer);

    wrap.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeMenus(wrap);
        tableEl.classList.remove("is-table-selected");
        selectedCol = null;
        selectedRow = null;
        highlight();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
        const base = model();
        if (tableEl.classList.contains("is-table-selected")) {
          event.preventDefault();
          void navigator.clipboard.writeText(tableToTsv(base));
          return;
        }
        if (selectedCol !== null) {
          const colIndex = selectedCol;
          event.preventDefault();
          const lines = [
            base.header[colIndex] ?? "",
            ...base.rows.map((row) => row[colIndex] ?? ""),
          ];
          void navigator.clipboard.writeText(lines.join("\n"));
          return;
        }
        if (selectedRow !== null && selectedRow >= 0) {
          event.preventDefault();
          void navigator.clipboard.writeText(
            (base.rows[selectedRow] ?? []).join("\t"),
          );
        }
      }
    });

    return wrap;
  }

  override ignoreEvent(event: Event): boolean {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    return (
      target.isContentEditable ||
      target.tagName === "BUTTON" ||
      target.closest("button") !== null ||
      target.closest(".cm-md-table-menu") !== null
    );
  }
}
