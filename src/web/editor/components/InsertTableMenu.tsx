import { useEffect, useId, useRef, useState, type ReactElement } from "react";

const GRID_ROWS = 6;
const GRID_COLS = 8;

export interface InsertTableMenuProps {
  open: boolean;
  onClose: () => void;
  onInsert: (rows: number, cols: number) => void;
}

function InsertTableMenuPanel({
  onClose,
  onInsert,
}: {
  onClose: () => void;
  onInsert: (rows: number, cols: number) => void;
}): ReactElement {
  const labelId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [hoverRows, setHoverRows] = useState(2);
  const [hoverCols, setHoverCols] = useState(2);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (
        rootRef.current !== null &&
        event.target instanceof Node &&
        !rootRef.current.contains(event.target)
      ) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={rootRef}
      className="insert-table-menu"
      role="dialog"
      aria-labelledby={labelId}
    >
      <div id={labelId} className="insert-table-menu-label">
        {hoverRows} × {hoverCols}
      </div>
      <div
        className="insert-table-grid"
        style={{
          gridTemplateColumns: `repeat(${String(GRID_COLS)}, 1.1rem)`,
          gridTemplateRows: `repeat(${String(GRID_ROWS)}, 1.1rem)`,
        }}
        onMouseLeave={() => {
          setHoverRows(1);
          setHoverCols(1);
        }}
      >
        {Array.from({ length: GRID_ROWS * GRID_COLS }, (_, index) => {
          const row = Math.floor(index / GRID_COLS) + 1;
          const col = (index % GRID_COLS) + 1;
          const active = row <= hoverRows && col <= hoverCols;
          return (
            <button
              key={`${String(row)}-${String(col)}`}
              type="button"
              className={`insert-table-cell${active ? " is-active" : ""}`}
              aria-label={`${String(row)} by ${String(col)}`}
              onMouseEnter={() => {
                setHoverRows(row);
                setHoverCols(col);
              }}
              onClick={() => {
                onInsert(row, col);
                onClose();
              }}
            />
          );
        })}
      </div>
      <button
        type="button"
        className="insert-table-primary"
        onClick={() => {
          onInsert(hoverRows, hoverCols);
          onClose();
        }}
      >
        Insert {hoverRows} × {hoverCols} table
      </button>
      <button
        type="button"
        className="insert-table-custom"
        onClick={() => {
          const rowsRaw = window.prompt("Number of rows (1–20)", "3");
          if (rowsRaw === null) {
            return;
          }
          const colsRaw = window.prompt("Number of columns (1–30)", "3");
          if (colsRaw === null) {
            return;
          }
          const rows = Number(rowsRaw);
          const cols = Number(colsRaw);
          if (
            !Number.isFinite(rows) ||
            !Number.isFinite(cols) ||
            rows < 1 ||
            cols < 1
          ) {
            return;
          }
          onInsert(Math.min(20, Math.floor(rows)), Math.min(30, Math.floor(cols)));
          onClose();
        }}
      >
        Custom size…
      </button>
    </div>
  );
}

export function InsertTableMenu({
  open,
  onClose,
  onInsert,
}: InsertTableMenuProps): ReactElement | null {
  if (!open) {
    return null;
  }
  return <InsertTableMenuPanel onClose={onClose} onInsert={onInsert} />;
}
