"use client";

/** Старт, развёртка и кольцо эллипса. Сетку X/Y/W/H не заменяет. */
import { useEffect, useState } from "react";
import type { NodeData } from "@/lib/canvas-ydoc";
import {
  arcRatioPatch,
  arcStartPatch,
  arcSweepPatch,
  readArc,
} from "@/lib/canvas-design/layers-vector/ellipse-arc";
import { percentToRatio, ratioToPercent } from "@/lib/canvas-design/layers-vector/shape-edit";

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

export function EllipseFields({ n, disabled, onPatch }: { n: NodeData; disabled: boolean; onPatch: (p: Partial<NodeData>) => void }) {
  if (n.type !== "ellipse") return null;
  const arc = readArc(n);
  return (
    <div className="mt-1 grid grid-cols-2 gap-1">
      <Field
        label="Старт"
        title="Начало дуги: 0° сверху, дальше по часовой"
        value={arc.start}
        testId="insp-arc-start"
        disabled={disabled}
        min={-3600}
        max={3600}
        step={1}
        suffix="°"
        onChange={(v) => {
          if (!disabled) onPatch(arcStartPatch(v));
        }}
      />
      <Field
        label="Дуга"
        title="Развёртка сектора, градусы. 360 — целый эллипс, минус — против часовой"
        value={arc.sweep}
        testId="insp-arc-sweep"
        disabled={disabled}
        min={-360}
        max={360}
        step={1}
        suffix="°"
        onChange={(v) => {
          if (!disabled) onPatch(arcSweepPatch(v));
        }}
      />
      <Field
        label="Кольцо"
        title="Внутренний радиус, доля от внешнего"
        value={ratioToPercent(arc.ratio)}
        testId="insp-arc-ratio"
        disabled={disabled}
        min={0}
        max={100}
        step={0.1}
        suffix="%"
        onChange={(v) => {
          if (!disabled) onPatch(arcRatioPatch(percentToRatio(v)));
        }}
      />
    </div>
  );
}
