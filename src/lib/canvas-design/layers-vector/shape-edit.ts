/**
 * Число сторон/лучей и ratio многоугольника и звезды.
 * Звезда: ratio — innerRadius, 0..1, как у вендора (по умолчанию 0.382).
 * Многоугольник: ratio — скругление углов cornerRatio, 0..1.
 * Счётчик в редакторе ограничен 3..60: у схемы потолка нет, ручка без него уезжает в сотни.
 */
import type { NodeData, Point } from "@/lib/canvas-ydoc";
import { STAR_INNER } from "./pen";
import { serializePath, type Seg } from "./path";

export const SHAPE_COUNT_MIN = 3;
export const SHAPE_COUNT_MAX = 60;
/** Экранных пикселей на одну сторону или луч. Полный шаг, без округления половины. */
export const SHAPE_COUNT_STEP_PX = 16;
export const STAR_RATIO_DEFAULT = STAR_INNER;
export const SHAPE_HANDLE_HIT_PX = 10;

const CORNER_T0 = 0.12;
const CORNER_T1 = 0.5;

function finite(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function clampShapeCount(v: number): number {
  if (!Number.isFinite(v)) return SHAPE_COUNT_MIN;
  return Math.max(SHAPE_COUNT_MIN, Math.min(SHAPE_COUNT_MAX, Math.round(v)));
}

export function clampShapeRatio(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/** Как нарисовано: без потолка 60, чтобы документ с большим числом не прыгал, пока его не правят. */
export function readShapeCount(n: { type?: string; sides?: unknown; starPoints?: unknown }): number {
  const raw = n.type === "star" ? finite(n.starPoints) : finite(n.sides);
  const fallback = n.type === "star" ? 5 : 3;
  return Math.max(SHAPE_COUNT_MIN, Math.round(raw ?? fallback));
}

export function shapeRatio(n: { type?: string; innerRadius?: unknown; cornerRatio?: unknown }): number {
  if (n.type === "star") {
    const v = finite(n.innerRadius);
    return v === null ? STAR_RATIO_DEFAULT : clampShapeRatio(v);
  }
  const v = finite(n.cornerRatio);
  return v === null ? 0 : clampShapeRatio(v);
}

export function ratioToPercent(v: number): number {
  return Math.round(clampShapeRatio(v) * 1000) / 10;
}

export function percentToRatio(v: number): number {
  return clampShapeRatio(v / 100);
}

/**
 * alongPx — сдвиг вдоль касательной в экранных пикселях. По часовой число растёт.
 * Нулевой шаг не зажимает старт: документ с числом больше 60 остаётся, пока ручку не сдвинут.
 */
export function countAfterDrag(start: number, alongPx: number, stepPx = SHAPE_COUNT_STEP_PX): number {
  const step = stepPx > 0 ? stepPx : SHAPE_COUNT_STEP_PX;
  const base = Number.isFinite(start) ? Math.round(start) : SHAPE_COUNT_MIN;
  if (!Number.isFinite(alongPx)) return base;
  const steps = Math.trunc(alongPx / step);
  if (steps === 0) return base;
  return clampShapeCount(base + steps);
}

export function shapeCountPatch(type: string, count: number): Partial<NodeData> {
  const c = clampShapeCount(count);
  if (type === "star") return { starPoints: c };
  return { sides: c, points: undefined };
}

export function shapeRatioPatch(type: string, ratio: number): Partial<NodeData> {
  const r = Math.round(clampShapeRatio(ratio) * 10000) / 10000;
  if (type === "star") return { innerRadius: r };
  return { cornerRatio: r };
}

/** Ручка счёта снаружи вершины, дальше от центра на `out` в тех же единицах, что точки. */
export function countHandlePoint(vertex: Point, center: Point, out: number): Point {
  const dx = vertex.x - center.x;
  const dy = vertex.y - center.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: vertex.x + out, y: vertex.y };
  return { x: vertex.x + (dx / len) * out, y: vertex.y + (dy / len) * out };
}

/** Касательная по часовой (y вниз). Единичный вектор. */
export function countAxis(vertex: Point, center: Point): Point {
  const dx = vertex.x - center.x;
  const dy = vertex.y - center.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: 1, y: 0 };
  return { x: -dy / len, y: dx / len };
}

/** 0 — чуть внутрь от вершины (не на якоре трансформера), 1 — на полпути к центру. */
export function polygonRatioHandle(vertex: Point, center: Point, ratio: number): Point {
  const t = CORNER_T0 + clampShapeRatio(ratio) * (CORNER_T1 - CORNER_T0);
  return {
    x: vertex.x + (center.x - vertex.x) * t,
    y: vertex.y + (center.y - vertex.y) * t,
  };
}

export function polygonRatioAt(local: Point, vertex: Point, center: Point): number {
  const vx = center.x - vertex.x;
  const vy = center.y - vertex.y;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-8) return 0;
  const t = ((local.x - vertex.x) * vx + (local.y - vertex.y) * vy) / len2;
  return clampShapeRatio((t - CORNER_T0) / (CORNER_T1 - CORNER_T0));
}

/**
 * Луч первого внутреннего угла звезды — тот же угол, что у polygonVertices при i = 1.
 * outer — точка эллипса w×h на этом луче.
 */
export function starInnerRay(w: number, h: number, points: number): { center: Point; outer: Point } {
  const k = Math.max(SHAPE_COUNT_MIN, Math.round(Number.isFinite(points) ? points : 5));
  const cx = w / 2;
  const cy = h / 2;
  const a = -Math.PI / 2 + Math.PI / k;
  return { center: { x: cx, y: cy }, outer: { x: cx + Math.cos(a) * cx, y: cy + Math.sin(a) * cy } };
}

/** Доля проекции точки на луч center→outer. 1 — на внешнем эллипсе. */
export function starRatioAlong(local: Point, center: Point, outer: Point): number {
  const vx = outer.x - center.x;
  const vy = outer.y - center.y;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-8) return 0;
  const t = ((local.x - center.x) * vx + (local.y - center.y) * vy) / len2;
  return clampShapeRatio(t);
}

export function flipLocal(p: Point, w: number, h: number, flipX: boolean, flipY: boolean): Point {
  return { x: flipX ? w - p.x : p.x, y: flipY ? h - p.y : p.y };
}

export function pickShapeHandle(
  world: Point,
  handles: { kind: "count" | "ratio"; x: number; y: number }[],
  scale: number,
  radiusPx = SHAPE_HANDLE_HIT_PX,
): "count" | "ratio" | null {
  const s = scale > 0 ? scale : 1;
  let best: { kind: "count" | "ratio"; d: number } | null = null;
  for (const h of handles) {
    const d = Math.hypot(world.x - h.x, world.y - h.y) * s;
    if (d <= radiusPx && (!best || d < best.d)) best = { kind: h.kind, d };
  }
  return best?.kind ?? null;
}

/** Квадратичные скругления. Пустая строка — острые углы (ratio 0 или вырожденные рёбра). */
export function roundedPolygonPath(pts: Point[], ratio: number): string {
  const q = clampShapeRatio(ratio);
  const n = pts.length;
  if (n < 3 || q <= 0) return "";
  const segs: Seg[] = [];
  for (let i = 0; i < n; i++) {
    const v = pts[i];
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    const px = prev.x - v.x;
    const py = prev.y - v.y;
    const nx = next.x - v.x;
    const ny = next.y - v.y;
    const lp = Math.hypot(px, py);
    const ln = Math.hypot(nx, ny);
    if (lp < 1e-6 || ln < 1e-6) return "";
    const t = (q * Math.min(lp, ln)) / 2;
    const p1x = v.x + (px / lp) * t;
    const p1y = v.y + (py / lp) * t;
    const p2x = v.x + (nx / ln) * t;
    const p2y = v.y + (ny / ln) * t;
    if (i === 0) segs.push({ t: "M", x: p1x, y: p1y });
    else segs.push({ t: "L", x: p1x, y: p1y });
    segs.push({ t: "Q", x1: v.x, y1: v.y, x: p2x, y: p2y });
  }
  segs.push({ t: "Z" });
  return serializePath(segs);
}
