export type ColumnAlignment = "left" | "center" | "right" | null;

export interface TableModel {
  header: string[];
  alignments: ColumnAlignment[];
  rows: string[][];
}

function emptyRow(width: number): string[] {
  return Array.from({ length: width }, () => "");
}

function ensureWidth(model: TableModel): TableModel {
  const width = Math.max(model.header.length, 1);
  return {
    header: pad(model.header, width),
    alignments: padAlign(model.alignments, width),
    rows: model.rows.map((row) => pad(row, width)),
  };
}

function pad(cells: string[], width: number): string[] {
  const next = cells.slice(0, width);
  while (next.length < width) {
    next.push("");
  }
  return next;
}

function padAlign(
  alignments: ColumnAlignment[],
  width: number,
): ColumnAlignment[] {
  const next = alignments.slice(0, width);
  while (next.length < width) {
    next.push(null);
  }
  return next;
}

export function createEmptyTable(cols: number, bodyRows: number): TableModel {
  const width = Math.max(1, Math.min(30, Math.floor(cols)));
  const rows = Math.max(0, Math.min(50, Math.floor(bodyRows)));
  return {
    header: Array.from({ length: width }, (_, index) => `Column ${String(index + 1)}`),
    alignments: Array.from({ length: width }, () => null),
    rows: Array.from({ length: rows }, () => emptyRow(width)),
  };
}

export function insertColumn(
  model: TableModel,
  index: number,
  side: "left" | "right",
): TableModel {
  const base = ensureWidth(model);
  const at = side === "left" ? index : index + 1;
  const clamped = Math.max(0, Math.min(base.header.length, at));
  const header = [...base.header];
  const alignments = [...base.alignments];
  header.splice(clamped, 0, "Column");
  alignments.splice(clamped, 0, null);
  return {
    header,
    alignments,
    rows: base.rows.map((row) => {
      const next = [...row];
      next.splice(clamped, 0, "");
      return next;
    }),
  };
}

export function deleteColumn(model: TableModel, index: number): TableModel | null {
  const base = ensureWidth(model);
  if (base.header.length <= 1 || index < 0 || index >= base.header.length) {
    return null;
  }
  return {
    header: base.header.filter((_, i) => i !== index),
    alignments: base.alignments.filter((_, i) => i !== index),
    rows: base.rows.map((row) => row.filter((_, i) => i !== index)),
  };
}

export function duplicateColumn(model: TableModel, index: number): TableModel {
  const base = ensureWidth(model);
  const header = [...base.header];
  const alignments = [...base.alignments];
  header.splice(index + 1, 0, header[index] ?? "Column");
  alignments.splice(index + 1, 0, alignments[index] ?? null);
  return {
    header,
    alignments,
    rows: base.rows.map((row) => {
      const next = [...row];
      next.splice(index + 1, 0, row[index] ?? "");
      return next;
    }),
  };
}

export function moveColumn(
  model: TableModel,
  index: number,
  direction: -1 | 1,
): TableModel {
  const base = ensureWidth(model);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= base.header.length) {
    return base;
  }
  const swap = <T,>(items: T[]): T[] => {
    const next = [...items];
    const left = next[index];
    const right = next[target];
    if (left === undefined || right === undefined) {
      return next;
    }
    next[index] = right;
    next[target] = left;
    return next;
  };
  return {
    header: swap(base.header),
    alignments: swap(base.alignments),
    rows: base.rows.map((row) => swap(row)),
  };
}

export function setColumnAlignment(
  model: TableModel,
  index: number,
  alignment: ColumnAlignment,
): TableModel {
  const base = ensureWidth(model);
  if (index < 0 || index >= base.alignments.length) {
    return base;
  }
  const alignments = [...base.alignments];
  alignments[index] = alignment;
  return { ...base, alignments };
}

export function insertRow(
  model: TableModel,
  /** -1 = header boundary: insert as first body row; body index otherwise */
  bodyIndex: number,
  side: "above" | "below",
): TableModel {
  const base = ensureWidth(model);
  const width = base.header.length;
  const row = emptyRow(width);
  if (base.rows.length === 0) {
    return { ...base, rows: [row] };
  }
  let at =
    side === "above" ? Math.max(0, bodyIndex) : Math.min(base.rows.length, bodyIndex + 1);
  if (bodyIndex < 0) {
    at = side === "above" ? 0 : 0;
  }
  const rows = [...base.rows];
  rows.splice(at, 0, row);
  return { ...base, rows };
}

export function deleteRow(model: TableModel, bodyIndex: number): TableModel | null {
  const base = ensureWidth(model);
  if (bodyIndex < 0 || bodyIndex >= base.rows.length) {
    return null;
  }
  return {
    ...base,
    rows: base.rows.filter((_, i) => i !== bodyIndex),
  };
}

export function duplicateRow(model: TableModel, bodyIndex: number): TableModel {
  const base = ensureWidth(model);
  if (bodyIndex < 0 || bodyIndex >= base.rows.length) {
    return base;
  }
  const rows = [...base.rows];
  rows.splice(bodyIndex + 1, 0, [...(rows[bodyIndex] ?? emptyRow(base.header.length))]);
  return { ...base, rows };
}

export function moveRow(
  model: TableModel,
  bodyIndex: number,
  direction: -1 | 1,
): TableModel {
  const base = ensureWidth(model);
  const target = bodyIndex + direction;
  if (
    bodyIndex < 0 ||
    target < 0 ||
    target >= base.rows.length ||
    bodyIndex >= base.rows.length
  ) {
    return base;
  }
  const rows = [...base.rows];
  const left = rows[bodyIndex];
  const right = rows[target];
  if (left === undefined || right === undefined) {
    return base;
  }
  rows[bodyIndex] = right;
  rows[target] = left;
  return { ...base, rows };
}

export function setCell(
  model: TableModel,
  kind: "header" | "body",
  rowIndex: number,
  colIndex: number,
  value: string,
): TableModel {
  const base = ensureWidth(model);
  if (colIndex < 0 || colIndex >= base.header.length) {
    return base;
  }
  if (kind === "header") {
    const header = [...base.header];
    header[colIndex] = value;
    return { ...base, header };
  }
  if (rowIndex < 0 || rowIndex >= base.rows.length) {
    return base;
  }
  const rows = base.rows.map((row) => [...row]);
  const row = rows[rowIndex] ?? emptyRow(base.header.length);
  row[colIndex] = value;
  rows[rowIndex] = row;
  return { ...base, rows };
}

export function tableToTsv(model: TableModel): string {
  const base = ensureWidth(model);
  const lines = [base.header, ...base.rows].map((row) =>
    row.map((cell) => cell.replace(/\t/gu, " ").replace(/\n/gu, " ")).join("\t"),
  );
  return lines.join("\n");
}

export function tsvToTable(tsv: string): TableModel | null {
  const lines = tsv
    .replace(/\r\n/gu, "\n")
    .replace(/\r/gu, "\n")
    .split("\n")
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    return null;
  }
  const grid = lines.map((line) => line.split("\t"));
  const width = Math.max(...grid.map((row) => row.length), 1);
  const header = pad(grid[0] ?? [], width);
  const rows = grid.slice(1).map((row) => pad(row, width));
  return {
    header,
    alignments: Array.from({ length: width }, () => null),
    rows,
  };
}

export function applyTsvPaste(
  model: TableModel,
  startRow: number,
  startCol: number,
  tsv: string,
): TableModel {
  const pasted = tsvToTable(tsv);
  if (pasted === null) {
    return model;
  }
  let base = ensureWidth(model);
  const needCols = startCol + pasted.header.length;
  while (base.header.length < needCols) {
    base = insertColumn(base, base.header.length - 1, "right");
  }
  const isHeaderTarget = startRow < 0;
  if (isHeaderTarget) {
    const header = [...base.header];
    for (let c = 0; c < pasted.header.length; c += 1) {
      header[startCol + c] = pasted.header[c] ?? "";
    }
    base = { ...base, header };
    const rows = base.rows.map((row) => [...row]);
    for (let r = 0; r < pasted.rows.length; r += 1) {
      while (rows.length <= r) {
        rows.push(emptyRow(base.header.length));
      }
      const targetRow = rows[r] ?? emptyRow(base.header.length);
      rows[r] = targetRow;
      for (let c = 0; c < pasted.header.length; c += 1) {
        targetRow[startCol + c] = pasted.rows[r]?.[c] ?? "";
      }
    }
    return ensureWidth({ ...base, rows });
  }

  const rows = base.rows.map((row) => [...row]);
  const allRows = [pasted.header, ...pasted.rows];
  for (let r = 0; r < allRows.length; r += 1) {
    const target = startRow + r;
    while (rows.length <= target) {
      rows.push(emptyRow(base.header.length));
    }
    const sourceRow = allRows[r] ?? [];
    const targetRow = rows[target] ?? emptyRow(base.header.length);
    rows[target] = targetRow;
    for (let c = 0; c < sourceRow.length; c += 1) {
      targetRow[startCol + c] = sourceRow[c] ?? "";
    }
  }
  return ensureWidth({ ...base, rows });
}
