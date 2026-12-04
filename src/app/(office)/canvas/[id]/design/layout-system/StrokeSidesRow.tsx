"use client";

/** Четыре толщины обводки. Выключено — обводка по всему контуру, как раньше. */
import type { StrokePaint } from "@/lib/canvas-ydoc";
import { readSides, uniformSides, withSides } from "@/lib/canvas-design/layout-system/stroke-sides";
import { NumberField } from "../NumberField";

export function StrokeSidesRow({ stroke, readOnly, onChange }: { stroke: StrokePaint; readOnly: boolean; onChange: (s: StrokePaint) => void }) {
  const sides = readSides(stroke);
  return (
    <div className="basis-full" data-testid="stroke-sides">
      <button
        type="button"
        className={`vd-canvas-btn${sides ? " vd-canvas-btn-on" : ""}`}
        aria-pressed={!!sides}
        aria-label="Обводка по сторонам"
        data-testid="stroke-sides-toggle"
        disabled={readOnly}
        onClick={() => onChange(withSides(stroke, sides ? null : uniformSides(stroke.width)))}
      >
        Стороны
      </button>
      {sides ? (
        <div className="mt-1 grid grid-cols-4 gap-1">
          <NumberField label="Сверху" testId="stroke-top" value={sides.top} min={0} max={500} disabled={readOnly} onChange={(v) => onChange(withSides(stroke, { ...sides, top: v }))} />
          <NumberField label="Справа" testId="stroke-right" value={sides.right} min={0} max={500} disabled={readOnly} onChange={(v) => onChange(withSides(stroke, { ...sides, right: v }))} />
          <NumberField label="Снизу" testId="stroke-bottom" value={sides.bottom} min={0} max={500} disabled={readOnly} onChange={(v) => onChange(withSides(stroke, { ...sides, bottom: v }))} />
          <NumberField label="Слева" testId="stroke-left" value={sides.left} min={0} max={500} disabled={readOnly} onChange={(v) => onChange(withSides(stroke, { ...sides, left: v }))} />
        </div>
      ) : null}
    </div>
  );
}
