"use client";

/** Наконечники линии и стрелки. Секцию обводки не заменяет. */
import { useEffect, useState } from "react";
import type { NodeData } from "@/lib/canvas-ydoc";
import {
  HEAD_KINDS,
  headKindPatch,
  headSizePatch,
  headStroke,
  isHeadKind,
  readHeads,
  readHeadSize,
  type HeadKind,
} from "@/lib/canvas-design/layers-vector/arrow-heads";

const LABELS: Record<HeadKind, string> = {
  none: "Нет",
  arrow: "Стрелка",
  triangle: "Треугольник",
  circle: "Круг",
  diamond: "Ромб",
};

const r2 = (v: number) => Math.round(v * 100) / 100;

function SizeField({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
}) {
  const [v, setV] = useState(String(r2(value)));
  useEffect(() => setV(String(r2(value))), [value]);
  const commit = () => {
    const n = Number(v.replace(",", "."));
    if (!Number.isFinite(n)) return setV(String(r2(value)));
    const c = Math.max(1, Math.min(200, n));
    if (c !== value) onChange(c);
    else setV(String(r2(value)));
  };
  return (
    <label className="cv-field flex items-center gap-1" title="Длина наконечника. Пустое поле в документе считает её от толщины обводки">
      <span className="cv-field-l shrink-0">Размер</span>
      <input
        data-testid="insp-head-size"
        className="cv-num w-full min-w-0 bg-transparent outline-none"
        value={v}
        disabled={disabled}
        inputMode="decimal"
        step={1}
        aria-label="Размер наконечника"
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setV(String(r2(value)));
        }}
      />
    </label>
  );
}

function KindSelect({
  label,
  testId,
  value,
  disabled,
  onChange,
}: {
  label: string;
  testId: string;
  value: HeadKind;
  disabled: boolean;
  onChange: (v: HeadKind) => void;
}) {
  return (
    <label className="cv-field flex items-center gap-1" title={label}>
      <span className="cv-field-l shrink-0">{label}</span>
      <select
        data-testid={testId}
        className="w-full min-w-0 rounded border border-line bg-transparent px-0.5 py-0.5 text-[length:var(--cv-fs-11)]"
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => {
          if (!disabled && isHeadKind(e.target.value)) onChange(e.target.value);
        }}
      >
        {HEAD_KINDS.map((k) => (
          <option key={k} value={k}>
            {LABELS[k]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function HeadFields({ n, disabled, onPatch }: { n: NodeData; disabled: boolean; onPatch: (p: Partial<NodeData>) => void }) {
  if (n.type !== "line" && n.type !== "arrow") return null;
  const heads = readHeads(n);
  const stroke = headStroke(n.strokes);
  const size = readHeadSize(n, stroke?.width ?? 1);
  return (
    <div className="mt-1 grid gap-1">
      <div className="grid grid-cols-2 gap-1">
        <KindSelect
          label="Начало"
          testId="insp-head-start"
          value={heads.start}
          disabled={disabled}
          onChange={(v) => onPatch(headKindPatch("start", v))}
        />
        <KindSelect
          label="Конец"
          testId="insp-head-end"
          value={heads.end}
          disabled={disabled}
          onChange={(v) => onPatch(headKindPatch("end", v))}
        />
      </div>
      <div className="grid grid-cols-2 gap-1">
        <SizeField value={size} disabled={disabled} onChange={(v) => onPatch(headSizePatch(v))} />
      </div>
    </div>
  );
}
