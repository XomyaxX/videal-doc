/**
 * Наконечники линии: none | arrow | triangle | dot (SCHEMA, startHead/endHead).
 * Если у стрелки конец не задан — рисуется залитый треугольник.
 */

export type HeadKind = "none" | "arrow" | "triangle" | "dot";
export type Pt = { x: number; y: number };

export type ArrowHeadDraw =
  | { kind: "triangle"; points: number[] }
  | { kind: "chevron"; points: number[] }
  | { kind: "dot"; x: number; y: number; r: number };

export function readHead(value: unknown): HeadKind {
  if (value === "arrow" || value === "triangle" || value === "dot" || value === "none") return value;
  return "none";
}

/** Конец стрелки без поля считается треугольником. Начало без поля — без наконечника. */
export function arrowStroke(
  points: readonly Pt[],
  startHead: unknown,
  endHead: unknown,
  strokeWidth: number,
): { shaft: Pt[]; heads: ArrowHeadDraw[] } {
  if (points.length < 2) return { shaft: points.map((p) => ({ ...p })), heads: [] };
  const start = readHead(startHead);
  const end = endHead == null ? "triangle" : readHead(endHead);
  const width = Math.max(1, strokeWidth);
  const length = Math.max(12, width * 5);
  const heads: ArrowHeadDraw[] = [];
  let a = points[0];
  let b = points[points.length - 1];
  const atStart = start === "none" ? null : makeHead(points[1], a, length, start);
  const atEnd = end === "none" ? null : makeHead(points[points.length - 2], b, length, end);
  if (atStart) {
    heads.push(atStart.draw);
    if (atStart.cut) a = atStart.cut;
  }
  if (atEnd) {
    heads.push(atEnd.draw);
    if (atEnd.cut) b = atEnd.cut;
  }
  const shaft = points.map((p, i) => (i === 0 ? a : i === points.length - 1 ? b : { ...p }));
  return { shaft, heads };
}

function makeHead(from: Pt, tip: Pt, length: number, kind: HeadKind): { draw: ArrowHeadDraw; cut: Pt | null } | null {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (!(dist > 0.001) || kind === "none") return null;
  const ux = dx / dist;
  const uy = dy / dist;
  const px = -uy;
  const py = ux;
  const half = length * 0.42;
  const base = { x: tip.x - ux * length, y: tip.y - uy * length };
  const left = { x: base.x + px * half, y: base.y + py * half };
  const right = { x: base.x - px * half, y: base.y - py * half };
  if (kind === "dot") {
    const r = Math.max(3, length * 0.28);
    return { draw: { kind: "dot", x: tip.x, y: tip.y, r }, cut: { x: tip.x - ux * r, y: tip.y - uy * r } };
  }
  if (kind === "arrow") {
    return { draw: { kind: "chevron", points: [left.x, left.y, tip.x, tip.y, right.x, right.y] }, cut: null };
  }
  return { draw: { kind: "triangle", points: [tip.x, tip.y, left.x, left.y, right.x, right.y] }, cut: base };
}
