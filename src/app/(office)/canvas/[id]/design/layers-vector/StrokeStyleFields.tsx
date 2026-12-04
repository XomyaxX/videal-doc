"use client";

/** Штрих, конец и стык. Ряды цвета и толщины в секции «Обводка» не заменяет. */
import { useEffect, useState } from "react";
import type { NodeData, StrokePaint } from "@/lib/canvas-ydoc";
import {
  CAPS,
  JOINS,
  applyCap,
  applyDash,
  applyJoin,
  formatDash,
  isCap,
  isJoin,
  readCap,
  readJoin,
  strokeAt,
  type StrokeCap,
  type StrokeJoin,
} from "@/lib/canvas-design/layers-vector/stroke-style";

const CAP_LABEL: Record<StrokeCap, string> = { butt: "Срез", round: "Круг", square: "Квадрат" };
const JOIN_LABEL: Record<StrokeJoin, string> = { miter: "Острый", round: "Круг", bevel: "Скос" };

function DashField({
  value,
  disabled,
  testId,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  testId: string;
  onCommit: (text: string) => void;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    if (v.trim() === value.trim()) return setV(value);
    onCommit(v);
  };
  return (
    <label className="cv-field flex items-center gap-1" title="Длины штриха и пробела. Пусто — сплошная линия">
      <span className="cv-field-l shrink-0">Штрих</span>
      <input
        data-testid={testId}
        className="cv-num w-full min-w-0 bg-transparent outline-none"
        value={v}
        disabled={disabled}
        placeholder="сплошная"
        aria-label="Штрих обводки"
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setV(value);
        }}
      />
    </label>
  );
}

export function StrokeStyleFields({
  n,
  strokes,
  disabled,
  onPatch,
}: {
  n: NodeData;
  strokes: StrokePaint[];
  disabled: boolean;
  onPatch: (p: Partial<NodeData>) => void;
}) {
  if (n.type !== "line" && n.type !== "arrow" && n.type !== "vector") return null;
  if (!strokes.length) return null;
  const write = (index: number, next: StrokePaint) => {
    if (!disabled) onPatch(strokeAt(strokes, index, next));
  };
  return (
    <div className="mt-1 grid gap-1">
      {strokes.map((s, i) => (
        <div key={i} className="grid gap-1" data-testid={`stroke-style-${i}`}>
          {strokes.length > 1 ? <span className="text-[length:var(--cv-fs-11)] text-muted">Обводка {i + 1}</span> : null}
          <DashField value={formatDash(s.dash)} disabled={disabled} testId={`insp-stroke-dash-${i}`} onCommit={(text) => write(i, applyDash(s, text))} />
          <div className="grid grid-cols-2 gap-1">
            <label className="cv-field flex items-center gap-1" title="Конец линии: срез, круг или квадрат">
              <span className="cv-field-l shrink-0">Конец</span>
              <select
                data-testid={`insp-stroke-cap-${i}`}
                className="w-full min-w-0 rounded border border-line bg-transparent px-0.5 py-0.5 text-[length:var(--cv-fs-11)]"
                value={readCap(s.cap)}
                disabled={disabled}
                aria-label="Конец линии"
                onChange={(e) => {
                  if (isCap(e.target.value)) write(i, applyCap(s, e.target.value));
                }}
              >
                {CAPS.map((k) => (
                  <option key={k} value={k}>
                    {CAP_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="cv-field flex items-center gap-1" title="Стык в углу: острый, круг или скос">
              <span className="cv-field-l shrink-0">Стык</span>
              <select
                data-testid={`insp-stroke-join-${i}`}
                className="w-full min-w-0 rounded border border-line bg-transparent px-0.5 py-0.5 text-[length:var(--cv-fs-11)]"
                value={readJoin(s.join)}
                disabled={disabled}
                aria-label="Стык обводки"
                onChange={(e) => {
                  if (isJoin(e.target.value)) write(i, applyJoin(s, e.target.value));
                }}
              >
                {JOINS.map((k) => (
                  <option key={k} value={k}>
                    {JOIN_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      ))}
    </div>
  );
}
