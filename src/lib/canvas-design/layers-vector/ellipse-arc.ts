/**
 * Дуга эллипса: старт, развёртка и внутренний радиус (сектор и кольцо).
 * 0° — верх, дальше по часовой (y вниз). Полный эллипс без дырки — пустой контур,
 * вызывающий оставляет прежние кубики. Дуги A не пишем: parsePath схлопывает их в отрезок.
 * Поля arcStart, arcSweep (градусы), arcRatio (0..1). Вендорный SVG их не читает.
 */
import type { NodeData, Point } from "@/lib/canvas-ydoc";
import { serializePath, type Seg } from "./path";

const FULL = 360;

function finite(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function norm360(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const d = deg % FULL;
  return d < 0 ? d + FULL : d;
}

/** Кратчайший поворот от 0, диапазон -180..180. */
export function signed180(deg: number): number {
  const d = norm360(deg);
  return d > 180 ? d - FULL : d;
}

export function clampSweep(v: number): number {
  if (!Number.isFinite(v)) return FULL;
  return Math.max(-FULL, Math.min(FULL, v));
}

export function clampArcRatio(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/** Индекс нужен, чтобы NodeData не считался слабым типом без общих полей. */
type ArcNode = {
  arcStart?: unknown;
  arcSweep?: unknown;
  arcRatio?: unknown;
  [key: string]: unknown;
};

export function readArc(n: ArcNode): { start: number; sweep: number; ratio: number } {
  const start = finite(n.arcStart);
  const sweep = finite(n.arcSweep);
  const ratio = finite(n.arcRatio);
  return {
    start: start === null ? 0 : norm360(start),
    sweep: sweep === null ? FULL : clampSweep(sweep),
    ratio: ratio === null ? 0 : clampArcRatio(ratio),
  };
}

function arcIsOpen(a: { sweep: number; ratio: number }): boolean {
  if (a.ratio > 0.0001) return true;
  return Math.abs(Math.abs(a.sweep) - FULL) > 0.05;
}

/** Сектор или кольцо. Полный оборот без дырки рисуется прежним эллипсом. */
export function ellipseArcActive(n: ArcNode): boolean {
  return arcIsOpen(readArc(n));
}

export function arcStartPatch(v: number): Partial<NodeData> {
  return { arcStart: Math.round(norm360(v) * 100) / 100 };
}

export function arcSweepPatch(v: number): Partial<NodeData> {
  return { arcSweep: Math.round(clampSweep(v) * 100) / 100 };
}

export function arcRatioPatch(v: number): Partial<NodeData> {
  return { arcRatio: Math.round(clampArcRatio(v) * 10000) / 10000 };
}

/** Точка эллипса. radius 1 — внешний край, 0 — центр. */
export function arcPoint(w: number, h: number, deg: number, radius = 1): Point {
  const rx = (w / 2) * radius;
  const ry = (h / 2) * radius;
  const std = ((deg - 90) * Math.PI) / 180;
  return { x: w / 2 + rx * Math.cos(std), y: h / 2 + ry * Math.sin(std) };
}

export function arcAngleDeg(local: Point, w: number, h: number): number {
  const rx = w / 2;
  const ry = h / 2;
  if (!(rx > 0) || !(ry > 0)) return 0;
  const std = Math.atan2((local.y - ry) / ry, (local.x - rx) / rx);
  return norm360((std * 180) / Math.PI + 90);
}

/** Касательная по часовой, в локальных координатах узла. */
export function arcTangent(w: number, h: number, deg: number): Point {
  const rx = w / 2;
  const ry = h / 2;
  const std = ((deg - 90) * Math.PI) / 180;
  const tx = -rx * Math.sin(std);
  const ty = ry * Math.cos(std);
  const len = Math.hypot(tx, ty);
  if (len < 1e-8) return { x: 1, y: 0 };
  return { x: tx / len, y: ty / len };
}

/**
 * Конец дуги следует за указателем. Развёртка считается от исходного жеста, не шагами.
 * Полный эллипс открывается щелью: ручка уезжает на 10° — остаётся длинная дуга, не долька.
 */
export function sweepFromEnd(start: number, pointerDeg: number, previous: number): number {
  const prev = clampSweep(Number.isFinite(previous) ? previous : FULL);
  const end = norm360(start + prev);
  const delta = signed180(norm360(pointerDeg) - end);
  if (prev >= 359.5 && delta > 0.01) return clampSweep(delta - FULL);
  if (prev <= -359.5 && delta < -0.01) return clampSweep(delta + FULL);
  return clampSweep(prev + delta);
}

/** Начало двигается, конец дуги остаётся. Из двух оборотов берётся близкий к прежней развёртке. */
export function arcFromStartDrag(start: number, sweep: number, pointerDeg: number): { start: number; sweep: number } {
  const prev = clampSweep(Number.isFinite(sweep) ? sweep : FULL);
  const end = start + prev;
  const newStart = norm360(pointerDeg);
  let a = end - newStart;
  while (a > FULL) a -= FULL;
  while (a < -FULL) a += FULL;
  const b = Math.abs(a) < 1e-9 ? (prev >= 0 ? FULL : -FULL) : a > 0 ? a - FULL : a + FULL;
  const next = Math.abs(a - prev) <= Math.abs(b - prev) ? a : b;
  return { start: newStart, sweep: clampSweep(next) };
}

export function ratioAlongRay(local: Point, center: Point, outer: Point): number {
  const vx = outer.x - center.x;
  const vy = outer.y - center.y;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-8) return 0;
  const t = ((local.x - center.x) * vx + (local.y - center.y) * vy) / len2;
  return clampArcRatio(t);
}

export type ArcHandle = "start" | "end" | "ratio";

export function pickArcHandle(
  world: Point,
  handles: { kind: ArcHandle; x: number; y: number }[],
  scale: number,
  radiusPx = 10,
): ArcHandle | null {
  const s = scale > 0 ? scale : 1;
  let best: { kind: ArcHandle; d: number } | null = null;
  for (const h of handles) {
    const d = Math.hypot(world.x - h.x, world.y - h.y) * s;
    if (d <= radiusPx && (!best || d < best.d)) best = { kind: h.kind, d };
  }
  return best?.kind ?? null;
}

function arcBeziers(cx: number, cy: number, rx: number, ry: number, startDeg: number, sweepDeg: number): { start: Point; segs: Seg[] } {
  const n = Math.max(1, Math.ceil(Math.abs(sweepDeg) / 90 - 1e-9));
  const step = sweepDeg / n;
  const segs: Seg[] = [];
  let start: Point | null = null;
  for (let i = 0; i < n; i++) {
    const a0 = ((startDeg + step * i - 90) * Math.PI) / 180;
    const a1 = ((startDeg + step * (i + 1) - 90) * Math.PI) / 180;
    const delta = a1 - a0;
    const alpha = (4 / 3) * Math.tan(delta / 4);
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const q0 = { x: cx + rx * c0, y: cy + ry * s0 };
    const q1 = { x: cx + rx * (c0 - alpha * s0), y: cy + ry * (s0 + alpha * c0) };
    const q2 = { x: cx + rx * (c1 + alpha * s1), y: cy + ry * (s1 - alpha * c1) };
    const q3 = { x: cx + rx * c1, y: cy + ry * s1 };
    if (!start) start = q0;
    segs.push({ t: "C", x1: q1.x, y1: q1.y, x2: q2.x, y2: q2.y, x: q3.x, y: q3.y });
  }
  return { start: start ?? { x: cx, y: cy }, segs };
}

/** Пустая строка — это целый эллипс без дырки, его рисует прежний контур. */
export function ellipseArcPath(w: number, h: number, start: number, sweep: number, ratio: number): string {
  if (!(w > 0) || !(h > 0)) return "";
  const a = readArc({ arcStart: start, arcSweep: sweep, arcRatio: ratio });
  if (!arcIsOpen(a)) return "";
  const rx = w / 2;
  const ry = h / 2;
  const cx = rx;
  const cy = ry;
  if (Math.abs(a.sweep) < 0.05) {
    const p = arcPoint(w, h, a.start, 1);
    return serializePath([
      { t: "M", x: cx, y: cy },
      { t: "L", x: p.x, y: p.y },
    ]);
  }
  const outer = arcBeziers(cx, cy, rx, ry, a.start, a.sweep);
  const full = Math.abs(Math.abs(a.sweep) - FULL) <= 0.05;
  if (a.ratio <= 0.0001) {
    return serializePath([{ t: "M", x: cx, y: cy }, { t: "L", x: outer.start.x, y: outer.start.y }, ...outer.segs, { t: "Z" }]);
  }
  if (full) {
    const inner = arcBeziers(cx, cy, rx * a.ratio, ry * a.ratio, a.start, -Math.sign(a.sweep || 1) * FULL);
    return serializePath([
      { t: "M", x: outer.start.x, y: outer.start.y },
      ...outer.segs,
      { t: "Z" },
      { t: "M", x: inner.start.x, y: inner.start.y },
      ...inner.segs,
      { t: "Z" },
    ]);
  }
  const inner = arcBeziers(cx, cy, rx * a.ratio, ry * a.ratio, a.start + a.sweep, -a.sweep);
  return serializePath([
    { t: "M", x: outer.start.x, y: outer.start.y },
    ...outer.segs,
    { t: "L", x: inner.start.x, y: inner.start.y },
    ...inner.segs,
    { t: "Z" },
  ]);
}
