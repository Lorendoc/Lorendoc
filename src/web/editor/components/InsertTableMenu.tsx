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
        !rootRef.current.parentElement?.contains(event.target)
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
      <div id={labelId} className="insert-table-menu-label" aria-live="polite">
        {hoverCols} × {hoverRows}
      </div>
      <div
        className="insert-table-grid"
        style={{
          gridTemplateColumns: "repeat(" + String(GRID_COLS) + ", 1fr)",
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
              aria-label={String(col) + " columns, " + String(row) + " rows"}
              onFocus={() => {
                setHoverRows(row);
                setHoverCols(col);
              }}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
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
