/**
 * Перо: точки и ручки Безье, замыкание, правка.
 * Координаты — те, в которых зовут функции (мир или локаль узла).
 * Многоугольник по умолчанию — 3 стороны, звезда — 5 лучей, innerRadius 0.382
 * (как vertex formula вендора).
 */
import { parsePath, serializePath, type Seg } from "./path";

export const POLYGON_SIDES = 3;
export const STAR_POINTS = 5;
export const STAR_INNER = 0.382;

export type Vec = { x: number; y: number };
export type PenAnchor = { x: number; y: number; in: Vec | null; out: Vec | null };
export type PenDraft = { anchors: PenAnchor[]; closed: boolean };

export type PenPick =
  | { kind: "anchor"; i: number }
  | { kind: "in"; i: number }
  | { kind: "out"; i: number }
  | { kind: "edge"; i: number; t: number };

const EPS = 1e-6;

export function emptyDraft(): PenDraft {
  return { anchors: [], closed: false };
}

function sub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y };
}

function add(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y };
}

function lerp(a: Vec, b: Vec, t: number): Vec {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function nz(h: Vec | null): h is Vec {
  return !!h && Math.hypot(h.x, h.y) > EPS;
}

export function addAnchor(draft: PenDraft, p: Vec): PenDraft {
  if (draft.closed) return draft;
  return { ...draft, anchors: [...draft.anchors, { x: p.x, y: p.y, in: null, out: null }] };
}

/** Ручка исходящая у последней точки. Зеркало — входящая, если mirror. */
export function setLastOut(draft: PenDraft, p: Vec, mirror = true): PenDraft {
  const n = draft.anchors.length;
  if (!n || draft.closed) return draft;
  const last = draft.anchors[n - 1];
  const out = sub(p, last);
  const anchors = draft.anchors.slice();
  anchors[n - 1] = { ...last, out: nz(out) ? out : null, in: mirror ? (nz(out) ? { x: -out.x, y: -out.y } : null) : last.in };
  return { ...draft, anchors };
}

export function nearFirst(draft: PenDraft, p: Vec, tol: number): boolean {
  if (draft.closed || draft.anchors.length < 3) return false;
  const a = draft.anchors[0];
  return Math.hypot(p.x - a.x, p.y - a.y) <= tol;
}

export function closeDraft(draft: PenDraft): PenDraft {
  if (draft.anchors.length < 3 || draft.closed) return draft;
  return { ...draft, closed: true };
}

export function penBounds(draft: PenDraft): { x: number; y: number; w: number; h: number } | null {
  const pts: Vec[] = [];
  for (const a of draft.anchors) {
    pts.push(a);
    if (nz(a.in)) pts.push(add(a, a.in));
    if (nz(a.out)) pts.push(add(a, a.out));
  }
  if (!pts.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

type SegGeom =
  | { line: true; p0: Vec; p1: Vec }
  | { line: false; p0: Vec; c1: Vec; c2: Vec; p1: Vec };

function segmentGeom(draft: PenDraft, i: number): SegGeom {
  const n = draft.anchors.length;
  const p0 = draft.anchors[i];
  const p1 = draft.anchors[(i + 1) % n];
  if (!nz(p0.out) && !nz(p1.in)) return { line: true, p0, p1 };
  return {
    line: false,
    p0,
    c1: nz(p0.out) ? add(p0, p0.out) : p0,
    c2: nz(p1.in) ? add(p1, p1.in) : p1,
    p1,
  };
}

/** Путь. Меньше двух точек — пустая строка. origin вычитается (локаль узла). */
export function draftToPath(draft: PenDraft, origin: Vec = { x: 0, y: 0 }): string {
  const a = draft.anchors;
  if (a.length < 2) return "";
  const X = (p: Vec) => p.x - origin.x;
  const Y = (p: Vec) => p.y - origin.y;
  const segs: Seg[] = [{ t: "M", x: X(a[0]), y: Y(a[0]) }];
  const count = draft.closed ? a.length : a.length - 1;
  for (let i = 0; i < count; i++) {
    const g = segmentGeom(draft, i);
    if (g.line) segs.push({ t: "L", x: X(g.p1), y: Y(g.p1) });
    else segs.push({ t: "C", x1: X(g.c1), y1: Y(g.c1), x2: X(g.c2), y2: Y(g.c2), x: X(g.p1), y: Y(g.p1) });
  }
  if (draft.closed) segs.push({ t: "Z" });
  return serializePath(segs);
}

function rel(from: Vec, to: Vec): Vec | null {
  const d = sub(to, from);
  return nz(d) ? d : null;
}

/** Обратно к точкам. Берётся первый подконтур. */
export function pathToDraft(d: string): PenDraft | null {
  const segs = parsePath(d);
  const anchors: PenAnchor[] = [];
  let closed = false;
  let cx = 0;
  let cy = 0;
  let started = false;
  for (const g of segs) {
    if (g.t === "M") {
      if (started) break;
      started = true;
      anchors.push({ x: g.x, y: g.y, in: null, out: null });
      cx = g.x;
      cy = g.y;
    } else if (g.t === "L") {
      anchors.push({ x: g.x, y: g.y, in: null, out: null });
      cx = g.x;
      cy = g.y;
    } else if (g.t === "C") {
      const prev = anchors[anchors.length - 1];
      if (prev) prev.out = rel({ x: cx, y: cy }, { x: g.x1, y: g.y1 });
      anchors.push({ x: g.x, y: g.y, in: rel({ x: g.x, y: g.y }, { x: g.x2, y: g.y2 }), out: null });
      cx = g.x;
      cy = g.y;
    } else if (g.t === "Q") {
      const prev = anchors[anchors.length - 1];
      if (prev) prev.out = rel({ x: cx, y: cy }, { x: cx + (2 / 3) * (g.x1 - cx), y: cy + (2 / 3) * (g.y1 - cy) });
      const end = { x: g.x, y: g.y };
      const c2 = { x: g.x + (2 / 3) * (g.x1 - g.x), y: g.y + (2 / 3) * (g.y1 - g.y) };
      anchors.push({ ...end, in: rel(end, c2), out: null });
      cx = g.x;
      cy = g.y;
    } else if (g.t === "Z") {
      closed = true;
      // Замыкающий сегмент кончается в первой точке — это не новая вершина.
      const first = anchors[0];
      const last = anchors[anchors.length - 1];
      if (first && last && anchors.length > 2 && Math.hypot(last.x - first.x, last.y - first.y) <= 0.01) {
        if (last.in) first.in = last.in;
        anchors.pop();
      }
    }
  }
  if (anchors.length < 2) return null;
  return { anchors, closed };
}

export function scaleDraft(draft: PenDraft, sx: number, sy: number): PenDraft {
  const s = (v: Vec | null): Vec | null => (v ? { x: v.x * sx, y: v.y * sy } : null);
  return {
    closed: draft.closed,
    anchors: draft.anchors.map((a) => ({ x: a.x * sx, y: a.y * sy, in: s(a.in), out: s(a.out) })),
  };
}

function cubicAt(p0: Vec, c1: Vec, c2: Vec, p1: Vec, t: number): Vec {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return {
    x: b0 * p0.x + b1 * c1.x + b2 * c2.x + b3 * p1.x,
    y: b0 * p0.y + b1 * c1.y + b2 * c2.y + b3 * p1.y,
  };
}

function closestOn(draft: PenDraft, i: number, p: Vec): { t: number; d: number } {
  const g = segmentGeom(draft, i);
  let bestT = 0;
  let bestD = Infinity;
  const steps = 24;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const q = g.line ? lerp(g.p0, g.p1, t) : cubicAt(g.p0, g.c1, g.c2, g.p1, t);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bestD) {
      bestD = d;
      bestT = t;
    }
  }
  return { t: bestT, d: bestD };
}

/** Сначала ручки, потом точки, потом ребро. */
export function pickPen(draft: PenDraft, p: Vec, tol: number): PenPick | null {
  for (let i = 0; i < draft.anchors.length; i++) {
    const a = draft.anchors[i];
    if (nz(a.in) && Math.hypot(p.x - (a.x + a.in.x), p.y - (a.y + a.in.y)) <= tol) return { kind: "in", i };
    if (nz(a.out) && Math.hypot(p.x - (a.x + a.out.x), p.y - (a.y + a.out.y)) <= tol) return { kind: "out", i };
  }
  for (let i = 0; i < draft.anchors.length; i++) {
    const a = draft.anchors[i];
    if (Math.hypot(p.x - a.x, p.y - a.y) <= tol) return { kind: "anchor", i };
  }
  const segN = draft.closed ? draft.anchors.length : Math.max(0, draft.anchors.length - 1);
  let best: { i: number; t: number; d: number } | null = null;
  for (let i = 0; i < segN; i++) {
    const hit = closestOn(draft, i, p);
    if (hit.d <= tol && (!best || hit.d < best.d)) best = { i, t: hit.t, d: hit.d };
  }
  if (!best || best.t < 0.05 || best.t > 0.95) return null;
  return { kind: "edge", i: best.i, t: best.t };
}

export function moveAnchor(draft: PenDraft, i: number, p: Vec): PenDraft {
  if (!draft.anchors[i]) return draft;
  const anchors = draft.anchors.slice();
  anchors[i] = { ...anchors[i], x: p.x, y: p.y };
  return { ...draft, anchors };
}

export function moveHandle(draft: PenDraft, i: number, which: "in" | "out", abs: Vec, mirror: boolean): PenDraft {
  const a = draft.anchors[i];
  if (!a) return draft;
  const rel = sub(abs, a);
  const next: PenAnchor = { ...a, [which]: nz(rel) ? rel : null };
  if (mirror) {
    const other = which === "out" ? "in" : "out";
    next[other] = nz(rel) ? { x: -rel.x, y: -rel.y } : null;
  }
  const anchors = draft.anchors.slice();
  anchors[i] = next;
  return { ...draft, anchors };
}

/** Вставить точку на ребре i в доле t. Кубик режется де Кастельжо, прямая — линейно. */
export function insertEdge(draft: PenDraft, i: number, t: number): PenDraft {
  const g = segmentGeom(draft, i);
  const anchors = draft.anchors.slice();
  const nextIndex = (i + 1) % anchors.length;
  if (g.line) {
    const p = lerp(g.p0, g.p1, t);
    anchors.splice(i + 1, 0, { x: p.x, y: p.y, in: null, out: null });
    return { ...draft, anchors };
  }
  const a = lerp(g.p0, g.c1, t);
  const b = lerp(g.c1, g.c2, t);
  const c = lerp(g.c2, g.p1, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const mid = lerp(d, e, t);
  anchors[i] = { ...anchors[i], out: rel(g.p0, a) };
  anchors[nextIndex] = { ...anchors[nextIndex], in: rel(g.p1, c) };
  anchors.splice(i + 1, 0, { x: mid.x, y: mid.y, in: rel(mid, d), out: rel(mid, e) });
  return { ...draft, anchors };
}

export function removeAnchor(draft: PenDraft, i: number): PenDraft {
  if (!draft.anchors[i]) return draft;
  const anchors = draft.anchors.filter((_, k) => k !== i);
  return { anchors, closed: draft.closed && anchors.length >= 3 };
}

/** Прямоугольник протягивания. Shift — квадрат. Нулевой жест — 1×1, размер по умолчанию задаёт инструмент. */
export function shapeBox(a: Vec, b: Vec, square: boolean): { x: number; y: number; w: number; h: number } {
  let x2 = b.x;
  let y2 = b.y;
  if (square) {
    const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    x2 = a.x + Math.sign(b.x - a.x || 1) * s;
    y2 = a.y + Math.sign(b.y - a.y || 1) * s;
  }
  const x = Math.min(a.x, x2);
  const y = Math.min(a.y, y2);
  return { x, y, w: Math.max(1, Math.abs(x2 - a.x)), h: Math.max(1, Math.abs(y2 - a.y)) };
}
