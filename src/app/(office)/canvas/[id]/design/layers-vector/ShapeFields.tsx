"use client";

/** Стороны/лучи и ratio. Сетку X/Y/W/H не заменяет. */
import { useEffect, useState } from "react";
import type { NodeData } from "@/lib/canvas-ydoc";
import {
  SHAPE_COUNT_MAX,
  SHAPE_COUNT_MIN,
  clampShapeCount,
  percentToRatio,
  ratioToPercent,
  readShapeCount,
  shapeCountPatch,
  shapeRatio,
  shapeRatioPatch,
} from "@/lib/canvas-design/layers-vector/shape-edit";

const r2 = (v: number) => Math.round(v * 100) / 100;

function Field({
  label,
  title,
  value,
  testId,
  disabled,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string;
  title: string;
  value: number;
  testId: string;
  disabled: boolean;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  const [v, setV] = useState(String(r2(value)));
  useEffect(() => setV(String(r2(value))), [value]);
  const commit = () => {
    const n = Number(v.replace(",", "."));
    if (!Number.isFinite(n)) return setV(String(r2(value)));
    const c = Math.max(min, Math.min(max, n));
    if (c !== value) onChange(c);
    else setV(String(r2(value)));
  };
  return (
    <label className="cv-field flex items-center gap-1" title={title}>
      <span className="cv-field-l shrink-0">{label}</span>
      <input
        data-testid={testId}
        className="cv-num w-full min-w-0 bg-transparent outline-none"
        value={v}
        disabled={disabled}
        inputMode="decimal"
        step={step}
        aria-label={title}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setV(String(r2(value)));
        }}
      />
      {suffix ? <span className="cv-field-l">{suffix}</span> : null}
    </label>
  );
}

export function ShapeFields({ n, disabled, onPatch }: { n: NodeData; disabled: boolean; onPatch: (p: Partial<NodeData>) => void }) {
  if (n.type !== "polygon" && n.type !== "star") return null;
  const star = n.type === "star";
  const count = readShapeCount(n);
  const ratio = ratioToPercent(shapeRatio(n));
  return (
    <div className="mt-1 grid grid-cols-2 gap-1">
      <Field
        label={star ? "Лучи" : "Стороны"}
        title={star ? "Число лучей" : "Число сторон"}
        value={count}
        testId="insp-shape-count"
        disabled={disabled}
        min={SHAPE_COUNT_MIN}
        max={SHAPE_COUNT_MAX}
        step={1}
        onChange={(v) => {
          if (!disabled) onPatch(shapeCountPatch(n.type, clampShapeCount(v)));
        }}
      />
      <Field
        label={star ? "Соотн." : "Скругл."}
        title={star ? "Внутренний радиус, доля от внешнего" : "Скругление углов"}
        value={ratio}
        testId="insp-shape-ratio"
        disabled={disabled}
        min={0}
        max={100}
        step={0.1}
        suffix="%"
        onChange={(v) => {
          if (!disabled) onPatch(shapeRatioPatch(n.type, percentToRatio(v)));
        }}
      />
    </div>
  );
}
