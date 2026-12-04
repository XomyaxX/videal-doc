"use client";

/** Волна 1, п.5: панель пера/карандаша — цвет и толщина обводки. Видна, пока инструмент взведён. */
import { useState, useSyncExternalStore } from "react";
import { DEFAULT_PEN_STYLE, PEN_COLORS, PEN_WIDTH_MAX, PEN_WIDTH_MIN, clampPenWidth, getPenStyle, parsePenWidthInput, setPenStyle, subscribePenStyle } from "@/lib/canvas-design/layers-vector/pen-style";

export function usePenStyle() {
  return useSyncExternalStore(subscribePenStyle, getPenStyle, () => DEFAULT_PEN_STYLE);
}

export function PenStylePanel({ mode }: { mode: "pen" | "pencil" }) {
  const style = usePenStyle();
  // B2: черновик поля — пока человек печатает, значение не нормализуем; применяем на blur/Enter
  const [widthText, setWidthText] = useState<string | null>(null);
  const commitWidth = () => {
    if (widthText !== null) setPenStyle({ ...style, width: parsePenWidthInput(widthText, style.width) });
    setWidthText(null);
  };
  return (
    <div
      data-testid="pen-style-panel"
      data-mode={mode}
      className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-line px-2 py-1 text-[length:var(--cv-fs-12)] shadow"
      style={{ background: "var(--cv-surface, #fff)", color: "var(--cv-text-1, #111)" }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span className="opacity-70">{mode === "pen" ? "Перо" : "Карандаш"}</span>
      <span className="flex items-center gap-1" role="radiogroup" aria-label="Цвет обводки">
        {PEN_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={style.color === c}
            data-testid={`pen-color-${c === "auto" ? "auto" : c.slice(1)}`}
            title={c === "auto" ? "Авто: светлая на тёмном, тёмная на светлом" : c}
            onClick={() => setPenStyle({ ...style, color: c })}
            className="h-5 w-5 rounded-full border"
            style={{
              background: c === "auto" ? "linear-gradient(135deg,#111 0 50%,#fff 50% 100%)" : c,
              borderColor: "var(--cv-line, #ccc)",
              outline: style.color === c ? "2px solid var(--cv-sel, #0A84FF)" : "none",
              outlineOffset: 1,
            }}
          />
        ))}
      </span>
      <label className="flex items-center gap-1">
        <span className="opacity-70">Толщина</span>
        {/* P2-04: любая целая 1..16 — слайдер и поле */}
        <input
          type="range"
          data-testid="pen-width-range"
          data-pen-style-control=""
          aria-label="Толщина"
          min={PEN_WIDTH_MIN}
          max={PEN_WIDTH_MAX}
          step={1}
          value={style.width}
          onChange={(e) => setPenStyle({ ...style, width: clampPenWidth(Number(e.target.value)) })}
          className="w-24"
        />
        <input
          type="text"
          inputMode="decimal"
          data-testid="pen-width"
          data-pen-style-control=""
          aria-label="Толщина, px"
          value={widthText ?? String(style.width)}
          onFocus={(e) => {
            setWidthText(String(style.width));
            e.currentTarget.select();
          }}
          onChange={(e) => setWidthText(e.target.value)}
          onBlur={commitWidth}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const base = widthText !== null ? parsePenWidthInput(widthText, style.width) : style.width;
              const w = clampPenWidth(base + (e.key === "ArrowUp" ? 1 : -1));
              setPenStyle({ ...style, width: w });
              setWidthText(String(w));
            }
          }}
          className="w-12 rounded border border-line bg-transparent px-1"
        />
        <span className="opacity-70">px</span>
      </label>
    </div>
  );
}
