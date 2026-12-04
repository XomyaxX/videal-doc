"use client";

/** Центр и радиус радиального и ромбического градиента, в долях ширины и высоты. */
import type { GradientPaint } from "@/lib/canvas-ydoc";
import { NumInput } from "./NumInput";

export function GradientFields({ paint, disabled, onChange }: { paint: GradientPaint; disabled?: boolean; onChange: (next: GradientPaint) => void }) {
  const c = paint.center ?? { x: 0.5, y: 0.5 };
  const rad = paint.radius ?? { x: 0.5, y: 0.5 };
  const setC = (key: "x" | "y", v: number) => onChange({ ...paint, center: { ...c, [key]: v } });
  const setR = (key: "x" | "y", v: number) => onChange({ ...paint, radius: { ...rad, [key]: v } });
  return (
    <>
      <NumInput label="Цx" value={c.x} min={0} max={1} disabled={disabled} testId="grad-cx" onChange={(v) => setC("x", v)} />
      <NumInput label="Цy" value={c.y} min={0} max={1} disabled={disabled} testId="grad-cy" onChange={(v) => setC("y", v)} />
      <NumInput label="Rx" value={rad.x} min={0} max={2} disabled={disabled} testId="grad-rx" onChange={(v) => setR("x", v)} />
      <NumInput label="Ry" value={rad.y} min={0} max={2} disabled={disabled} testId="grad-ry" onChange={(v) => setR("y", v)} />
    </>
  );
}
