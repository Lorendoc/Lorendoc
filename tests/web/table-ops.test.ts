/** @vitest-environment happy-dom */

import { describe, expect, it } from "vitest";

import {
  cellPlainText,
  renderInlineMarkdown,
} from "../../src/web/editor/livePreview/cellInline.ts";
import {
  applyTsvPaste,
  createEmptyTable,
  deleteColumn,
  deleteRow,
  duplicateColumn,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  setCell,
  setColumnAlignment,
  tableToTsv,
  tsvToTable,
} from "../../src/web/editor/livePreview/tableOps.ts";
import {
  buildTableMarkdown,
  serializeTable,
} from "../../src/web/editor/livePreview/tables.ts";

describe("tableOps", () => {
  it("creates sized empty tables without placeholder labels", () => {
    const model = createEmptyTable(3, 2);
    expect(model.header).toEqual(["", "", ""]);
    expect(model.rows).toHaveLength(2);
    expect(model.rows[0]).toEqual(["", "", ""]);
  });

  it("inserts and deletes columns by index", () => {
    let model = createEmptyTable(2, 1);
    model = setCell(model, "body", 0, 0, "a");
    model = setCell(model, "body", 0, 1, "b");
    model = insertColumn(model, 0, "right");
    expect(model.header).toHaveLength(3);
    expect(model.rows[0]).toEqual(["a", "", "b"]);
    const pair = deleteColumn(model, 1);
    if (!pair) throw Error("Expected two columns");
    model = pair;
    expect(model.rows[0]).toEqual(["a", "b"]);
    const single = deleteColumn(model, 0);
    if (!single) throw Error("Expected a single column");
    expect(deleteColumn(single, 0)).toBeNull();
  });

  it("moves and duplicates columns and rows", () => {
    let model = createEmptyTable(2, 2);
    model = setCell(model, "body", 0, 0, "a");
    model = setCell(model, "body", 0, 1, "b");
    model = setCell(model, "body", 1, 0, "c");
    model = setCell(model, "body", 1, 1, "d");
    model = moveColumn(model, 0, 1);
    expect(model.rows[0]).toEqual(["b", "a"]);
    model = duplicateColumn(model, 0);
    expect(model.rows[0]).toEqual(["b", "b", "a"]);
    model = moveRow(model, 0, 1);
    expect(model.rows[0]?.[0]).toBe("d");
    model = insertRow(model, 0, "above");
    expect(model.rows).toHaveLength(3);
    expect(deleteRow(model, 0)?.rows).toHaveLength(2);
  });

  it("sets column alignment", () => {
    const model = setColumnAlignment(createEmptyTable(2, 1), 1, "center");
    expect(model.alignments[1]).toBe("center");
    expect(serializeTable(model)).toContain(":---:");
  });

  it("round-trips TSV and expands on paste", () => {
    const model = createEmptyTable(2, 1);
    const tsv = tableToTsv(
      setCell(setCell(model, "header", 0, 0, "A"), "body", 0, 0, "1"),
    );
    expect(tsv).toContain("\t");
    const parsed = tsvToTable(tsv);
    expect(parsed?.header[0]).toBe("A");
    const expanded = applyTsvPaste(
      createEmptyTable(1, 1),
      0,
      0,
      "X\tY\n1\t2\n3\t4",
    );
    expect(expanded.header).toHaveLength(2);
    // Paste into a body cell treats every TSV line as body rows.
    expect(expanded.rows).toHaveLength(3);
    expect(expanded.rows[0]).toEqual(["X", "Y"]);
    expect(expanded.rows[2]).toEqual(["3", "4"]);
  });

  it("builds insert markdown for custom sizes", () => {
    const md = buildTableMarkdown(4, 3);
    expect(md.split("\n")).toHaveLength(5);
    expect(md.split("\n")[0]).toBe("|  |  |  |  |");
  });
});

describe("cell inline markdown", () => {
  it("renders combined formatting and strips markers for plain text", () => {
    const fragment = renderInlineMarkdown("***hello***", (src) => src);
    expect(fragment.querySelector("strong em")?.textContent).toBe("hello");
    expect(cellPlainText("**bold** and `code`")).toBe("bold and code");
  });

  it("renders a safe inline subset without raw HTML injection", () => {
    const fragment = renderInlineMarkdown(
      "**bold** *em* ~~x~~ `c` [link](https://example.com) ![img](../assets/images/a.png)",
    );
    const holder = document.createElement("div");
    holder.append(fragment);
    expect(holder.querySelector("strong")?.textContent).toBe("bold");
    expect(holder.querySelector("em")?.textContent).toBe("em");
    expect(holder.querySelector("s")?.textContent).toBe("x");
    expect(holder.querySelector("code")?.textContent).toBe("c");
    expect(holder.querySelector("a")?.getAttribute("href")).toBe(
      "https://example.com",
    );
    expect(holder.querySelector("img")?.getAttribute("src")).toBe(
      "../assets/images/a.png",
    );
    expect(holder.innerHTML).not.toContain("<script");
  });

  it("escapes pipes through serialize after formatted cell edits", () => {
    const model = setCell(
      createEmptyTable(1, 1),
      "body",
      0,
      0,
      "a | b **bold**",
    );
    expect(serializeTable(model)).toContain("a \\| b **bold**");
  });
});
