/**
 * Измерения с Alt: зазор между двумя прямоугольниками или отступы до родителя.
 * Координаты мировые, ось x — горизонталь, ось y — вертикаль.
 */

export type MeasureBox = { x: number; y: number; w: number; h: number };

export type MeasureLine = {
  axis: "x" | "y";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  distance: number;
};

const right = (b: MeasureBox) => b.x + b.w;
const bottom = (b: MeasureBox) => b.y + b.h;

function mid(a0: number, a1: number, b0: number, b1: number, fallback: number) {
  const lo = Math.max(Math.min(a0, a1), Math.min(b0, b1));
  const hi = Math.min(Math.max(a0, a1), Math.max(b0, b1));
  if (hi > lo) return (lo + hi) / 2;
  return fallback;
}

function sameBox(a: MeasureBox, b: MeasureBox) {
  return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.h - b.h) < 0.01;
}

export function boxContains(outer: MeasureBox, inner: MeasureBox) {
  if (sameBox(outer, inner)) return false;
  return inner.x >= outer.x - 0.01 && inner.y >= outer.y - 0.01 && right(inner) <= right(outer) + 0.01 && bottom(inner) <= bottom(outer) + 0.01;
}

/** Один отрезок на ось, если прямоугольники по ней не пересекаются. */
export function measureGap(from: MeasureBox, to: MeasureBox): MeasureLine[] {
  const out: MeasureLine[] = [];
  const aL = from.x;
  const aR = right(from);
  const aT = from.y;
  const aB = bottom(from);
  const bL = to.x;
  const bR = right(to);
  const bT = to.y;
  const bB = bottom(to);
  const midY = mid(aT, aB, bT, bB, (aT + aB) / 2);
  const midX = mid(aL, aR, bL, bR, (aL + aR) / 2);
  if (aR <= bL) out.push({ axis: "x", x1: aR, y1: midY, x2: bL, y2: midY, distance: bL - aR });
  else if (bR <= aL) out.push({ axis: "x", x1: bR, y1: midY, x2: aL, y2: midY, distance: aL - bR });
  if (aB <= bT) out.push({ axis: "y", x1: midX, y1: aB, x2: midX, y2: bT, distance: bT - aB });
  else if (bB <= aT) out.push({ axis: "y", x1: midX, y1: bB, x2: midX, y2: aT, distance: aT - bB });
  return out;
}

/** Слева, справа, сверху и снизу — со знаком: отрицательное значит, что объект вылезает. */
export function measureToParent(child: MeasureBox, parent: MeasureBox): MeasureLine[] {
  if (!(parent.w > 0) || !(parent.h > 0)) return [];
  const cx = child.x + child.w / 2;
  const cy = child.y + child.h / 2;
  const left = child.x - parent.x;
  const rightD = right(parent) - right(child);
  const top = child.y - parent.y;
  const bottomD = bottom(parent) - bottom(child);
  return [
    { axis: "x", x1: parent.x, y1: cy, x2: child.x, y2: cy, distance: left },
    { axis: "x", x1: right(child), y1: cy, x2: right(parent), y2: cy, distance: rightD },
    { axis: "y", x1: cx, y1: parent.y, x2: cx, y2: child.y, distance: top },
    { axis: "y", x1: cx, y1: bottom(child), x2: cx, y2: bottom(parent), distance: bottomD },
  ];
}

/**
 * Что рисовать при зажатом Alt.
 * Чужой объект — зазор до него. Если он содержит выделение (или это родитель) — отступы до его краёв.
 * Пустое место — отступы до родителя. Страница без размера отступов не даёт.
 */
export function resolveAltMeasures(input: {
  selection: MeasureBox | null;
  parent: MeasureBox | null;
  hover: MeasureBox | null;
  hoverIsParent?: boolean;
}): MeasureLine[] {
  const { selection, parent, hover } = input;
  if (!selection) return [];
  if (hover && !sameBox(hover, selection)) {
    if (input.hoverIsParent || boxContains(hover, selection)) return measureToParent(selection, hover);
    if (boxContains(selection, hover)) return measureToParent(hover, selection);
    return measureGap(selection, hover);
  }
  if (parent) return measureToParent(selection, parent);
  return [];
}
