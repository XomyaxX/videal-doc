"use client";

/** Кнопки отражения у поля поворота. Та же команда, что Shift+H и Shift+V. */
import { FlipHorizontal2, FlipVertical2 } from "lucide-react";

type Axis = "h" | "v";

export function FlipButtons({ onFlip }: { onFlip: (axis: Axis) => void }) {
  return (
    <span className="flex shrink-0 items-center">
      <button
        type="button"
        className="cv-icon-btn cv-icon-btn-sm vd-canvas-btn"
        title="Отразить по горизонтали (Shift+H)"
        aria-label="Отразить по горизонтали (Shift+H)"
        data-testid="insp-flip-h"
        onClick={() => onFlip("h")}
      >
        <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button
        type="button"
        className="cv-icon-btn cv-icon-btn-sm vd-canvas-btn"
        title="Отразить по вертикали (Shift+V)"
        aria-label="Отразить по вертикали (Shift+V)"
        data-testid="insp-flip-v"
        onClick={() => onFlip("v")}
      >
        <FlipVertical2 className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
}
