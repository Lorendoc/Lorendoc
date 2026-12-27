import { useRef } from "react";

export function PaneResizeHandle({
  className,
  label,
  controls,
  value,
  min,
  max,
  step,
  unit,
  onResize,
}: {
  className: string;
  label: string;
  controls: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: "px" | "%";
  onResize: (value: number) => void;
}) {
  const drag = useRef<{
    pointerId: number;
    x: number;
    value: number;
    scale: number;
  } | null>(null);

  function resize(next: number): void {
    onResize(Math.min(max, Math.max(min, Math.round(next))));
  }

  return (
    <div
      className={`pane-resize-handle ${className}`}
      role="separator"
      aria-label={label}
      aria-controls={controls}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${String(value)}${unit}`}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        const available = event.currentTarget.parentElement?.clientWidth ?? 0;
        if (unit === "%" && available <= 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointerId: event.pointerId,
          x: event.clientX,
          value,
          scale: unit === "%" ? 100 / available : 1,
        };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start?.pointerId !== event.pointerId) return;
        resize(start.value + (event.clientX - start.x) * start.scale);
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.pointerId === event.pointerId) drag.current = null;
      }}
      onKeyDown={(event) => {
        const increment = event.shiftKey ? step * 4 : step;
        let next: number;
        switch (event.key) {
          case "ArrowLeft":
            next = value - increment;
            break;
          case "ArrowRight":
            next = value + increment;
            break;
          case "Home":
            next = min;
            break;
          case "End":
            next = max;
            break;
          default:
            return;
        }
        event.preventDefault();
        resize(next);
      }}
    />
  );
}
