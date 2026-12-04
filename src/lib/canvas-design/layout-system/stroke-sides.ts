/**
 * Обводка по сторонам прямоугольника и фрейма.
 * Нет поля sides — прежняя обводка по всему контуру.
 */
import type { StrokePaint } from "@/lib/canvas-ydoc";

export type StrokeSides = { top: number; right: number; bottom: number; left: number };
export type StrokeSide = keyof StrokeSides;
export type SideBand = { side: StrokeSide; x: number; y: number; w: number; h: number };

const BOX = new Set(["rect", "frame", "component", "instance", "section"]);

export function supportsSideStroke(type: string) {
  return BOX.has(type);
}

function clamp(v: number) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(500, Math.round(v * 100) / 100));
}

export function readSides(s: StrokePaint): StrokeSides | null {
  const raw = s.sides;
  if (!raw) return null;
  return { top: clamp(raw.top), right: clamp(raw.right), bottom: clamp(raw.bottom), left: clamp(raw.left) };
}

export function uniformSides(width: number): StrokeSides {
  const w = clamp(width);
  return { top: w, right: w, bottom: w, left: w };
}

/** Снять стороны или записать четыре толщины. width — максимум сторон, чтобы общая цифра не отставала. */
export function withSides(s: StrokePaint, sides: StrokeSides | null): StrokePaint {
  if (!sides) {
    const copy = { ...s };
    delete copy.sides;
    return copy;
  }
  const next = {
    top: clamp(sides.top),
    right: clamp(sides.right),
    bottom: clamp(sides.bottom),
    left: clamp(sides.left),
  };
  return { ...s, width: Math.max(next.top, next.right, next.bottom, next.left), sides: next };
}

/** Поле толщины: без сторон меняет width, со сторонами ставит одну толщину на все четыре. */
export function strokeWidthPatch(s: StrokePaint, width: number): StrokePaint {
  const sides = readSides(s);
  if (!sides) return { ...s, width: clamp(width) };
  return withSides(s, uniformSides(width));
}

/**
 * Полосы обводки в координатах узла.
 * inside — внутри рамки, center — по границе, outside — снаружи.
 */
export function sideBands(boxW: number, boxH: number, sides: StrokeSides, align: StrokePaint["align"]): SideBand[] {
  const w = Math.max(0, boxW);
  const h = Math.max(0, boxH);
  const out: SideBand[] = [];
  const push = (side: StrokeSide, weight: number, x: number, y: number, bw: number, bh: number) => {
    if (weight > 0) out.push({ side, x, y, w: bw, h: bh });
  };
  const top = clamp(sides.top);
  const right = clamp(sides.right);
  const bottom = clamp(sides.bottom);
  const left = clamp(sides.left);
  if (align === "outside") {
    push("top", top, 0, -top, w, top);
    push("right", right, w, 0, right, h);
    push("bottom", bottom, 0, h, w, bottom);
    push("left", left, -left, 0, left, h);
  } else if (align === "center") {
    push("top", top, 0, -top / 2, w, top);
    push("right", right, w - right / 2, 0, right, h);
    push("bottom", bottom, 0, h - bottom / 2, w, bottom);
    push("left", left, -left / 2, 0, left, h);
  } else {
    push("top", top, 0, 0, w, top);
    push("right", right, w - right, 0, right, h);
    push("bottom", bottom, 0, h - bottom, w, bottom);
    push("left", left, 0, 0, left, h);
  }
  return out;
}
