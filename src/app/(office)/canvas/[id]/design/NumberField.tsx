"use client";

/**
 * Общее числовое поле инспектора.
 * Подпись тянется: 1 за пиксель, Shift ×10, Alt ×0,1. Клик без движения — ввод.
 * Смешанное показывает «Смешанно»; scrub сдвигает каждую базу отдельно.
 */
import { useEffect, useRef, useState } from "react";
import { arrowStep, boundScrubUndo, clampNum, evalExpr, fmtNum, openScrub, scrubValues } from "@/lib/canvas-design/layout-system/number-field";

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  disabled,
  suffix,
  testId,
  mixed,
  bases,
  onBases,
  title,
  wideLabel,
}: {
  label: string;
  /** Полное имя поля (подсказка и aria-label), если label — значок. */
  title?: string;
  /** Подпись словом: ширина по тексту, а не 1–2 символа (QA P2-10: «Зазор» налезал на число). */
  wideLabel?: boolean;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  suffix?: string;
  testId?: string;
  mixed?: boolean;
  /** Свои числа объектов. Нет — берётся value. */
  bases?: number[];
  /** Относительный scrub и стрелки по базам. Ввод по-прежнему onChange. */
  onBases?: (values: number[]) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const drag = useRef<{ acc: number; startX: number; moved: boolean; stop: () => void; endUndo: () => void } | null>(null);
  const text = draft ?? (mixed ? "" : fmtNum(value));

  useEffect(() => {
    return () => {
      const d = drag.current;
      if (!d) return;
      d.stop();
      if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
      d.endUndo();
      drag.current = null;
    };
  }, []);

  const commit = () => {
    const raw = draft ?? text;
    setDraft(null);
    const n = evalExpr(raw, value);
    if (n == null) return;
    const c = clampNum(n, min, max);
    if (mixed || c !== clampNum(value, min, max)) onChange(c);
  };

  const emit = (next: number[]) => {
    if (onBases) onBases(next);
    else if (next.length) onChange(next[0]);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startBases = bases && bases.length ? bases.slice() : [value];
    const state = { acc: 0, startX: e.clientX, moved: false, stop: () => {}, endUndo: openScrub(boundScrubUndo()) };
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (document.pointerLockElement) d.acc += ev.movementX;
      else d.acc = ev.clientX - d.startX;
      if (Math.abs(d.acc) < 1) return;
      d.moved = true;
      emit(scrubValues(startBases, d.acc, ev.shiftKey, ev.altKey, min, max));
    };
    const up = () => {
      const d = drag.current;
      if (!d) return;
      d.stop();
      drag.current = null;
      if (document.pointerLockElement) document.exitPointerLock();
      d.endUndo();
      if (!d.moved) inputRef.current?.focus();
    };
    state.stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    drag.current = state;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    try {
      const res = e.currentTarget.requestPointerLock?.();
      if (res && typeof (res as Promise<void>).catch === "function") void (res as Promise<void>).catch(() => {});
    } catch {
      /* нет Pointer Lock — шаг по clientX */
    }
  };

  return (
    <label className="cv-field flex items-center gap-1">
      <span
        className={`cv-field-l ${wideLabel ? "w-auto pr-1" : "w-5"} shrink-0 select-none touch-none ${disabled ? "" : "cursor-ew-resize"}`}
        title={disabled ? title : `${title ? `${title}. ` : ""}Тяните влево или вправо. Shift ×10, Alt ×0,1`}
        data-testid={testId ? `${testId}-scrub` : undefined}
        onPointerDown={onPointerDown}
      >
        {label}
      </span>
      <input
        ref={inputRef}
        data-testid={testId}
        className="cv-num w-full min-w-0 bg-transparent outline-none"
        value={text}
        placeholder={mixed ? "Смешанно" : undefined}
        disabled={disabled}
        inputMode="decimal"
        step={step}
        aria-label={title || label}
        onFocus={() => setDraft(mixed ? "" : fmtNum(value))}
        onBlur={commit}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const stepN = arrowStep(e.key === "ArrowDown", e.shiftKey);
            if (mixed && bases && bases.length && onBases && (draft == null || draft === "")) {
              onBases(bases.map((b) => clampNum(b + stepN, min, max)));
              setDraft(null);
              return;
            }
            const from = evalExpr(draft ?? fmtNum(value), value);
            if (from == null) return;
            const c = clampNum(from + stepN, min, max);
            setDraft(null);
            if (mixed || c !== clampNum(value, min, max)) onChange(c);
            return;
          }
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setDraft(null);
        }}
      />
      {suffix ? <span className="cv-field-l">{suffix}</span> : null}
    </label>
  );
}
