/**
 * Разбор и сборка SVG path (M/L/H/V/C/Q/S/T/Z и относительные).
 * Дуги A рисуются отрезком до конечной точки: перо их не пишет.
 * Координаты — в системе узла, аффинные преобразования сохраняют Безье.
 */
import { apply, type Mat, type Point } from "@/lib/canvas-ydoc";

export type Seg =
  | { t: "M"; x: number; y: number }
  | { t: "L"; x: number; y: number }
  | { t: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { t: "Q"; x1: number; y1: number; x: number; y: number }
  | { t: "Z" };

export type Subpath = { points: Point[]; closed: boolean };
export type BBox = { x: number; y: number; w: number; h: number };

const TOKEN = /[MmLlHhVvCcQqSsTtAaZz]|[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/g;

function tokens(d: string): ({ cmd: string } | { n: number })[] {
  const out: ({ cmd: string } | { n: number })[] = [];
  for (const m of d.matchAll(TOKEN)) {
    const s = m[0];
    if (/[A-Za-z]/.test(s)) out.push({ cmd: s });
    else out.push({ n: Number(s) });
  }
  return out;
}

const ARGC: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, q: 4, s: 4, t: 2, a: 7, z: 0 };

/** Разобрать d в абсолютные сегменты M/L/C/Q/Z. */
export function parsePath(d: string): Seg[] {
  const tok = tokens(d || "");
  const segs: Seg[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = "";
  let prevCtrl: Point | null = null;
  const read = () => {
    const t = tok[i++];
    return t && "n" in t ? t.n : 0;
  };
  while (i < tok.length) {
    const t = tok[i];
    if (t && "cmd" in t) {
      cmd = t.cmd;
      i++;
    } else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const op = cmd.toLowerCase();
    const need = ARGC[op];
    if (need === undefined) break;
    if (op === "z") {
      segs.push({ t: "Z" });
      cx = sx;
      cy = sy;
      prevCtrl = null;
      continue;
    }
    if (i + need > tok.length + (tok[i] && "cmd" in tok[i] ? 0 : 0)) {
      // не хватает чисел — останавливаемся, не выдумываем координаты
      const rest = tok.slice(i).filter((x) => "n" in x).length;
      if (rest < need) break;
    }
    const x0 = cx;
    const y0 = cy;
    if (op === "m" || op === "l" || op === "t") {
      const x = read() + (rel ? cx : 0);
      const y = read() + (rel ? cy : 0);
      if (op === "m") {
        segs.push({ t: "M", x, y });
        sx = x;
        sy = y;
        cmd = rel ? "l" : "L";
      } else if (op === "t") {
        const c: Point = prevCtrl ? { x: 2 * x0 - prevCtrl.x, y: 2 * y0 - prevCtrl.y } : { x: x0, y: y0 };
        segs.push({ t: "Q", x1: c.x, y1: c.y, x, y });
        prevCtrl = c;
        cx = x;
        cy = y;
        continue;
      } else segs.push({ t: "L", x, y });
      prevCtrl = null;
      cx = x;
      cy = y;
    } else if (op === "h" || op === "v") {
      const v = read();
      const x = op === "h" ? v + (rel ? cx : 0) : cx;
      const y = op === "v" ? v + (rel ? cy : 0) : cy;
      segs.push({ t: "L", x, y });
      prevCtrl = null;
      cx = x;
      cy = y;
    } else if (op === "c") {
      const x1 = read() + (rel ? x0 : 0);
      const y1 = read() + (rel ? y0 : 0);
      const x2 = read() + (rel ? x0 : 0);
      const y2 = read() + (rel ? y0 : 0);
      const x = read() + (rel ? x0 : 0);
      const y = read() + (rel ? y0 : 0);
      segs.push({ t: "C", x1, y1, x2, y2, x, y });
      prevCtrl = { x: x2, y: y2 };
      cx = x;
      cy = y;
    } else if (op === "s") {
      const x2 = read() + (rel ? x0 : 0);
      const y2 = read() + (rel ? y0 : 0);
      const x = read() + (rel ? x0 : 0);
      const y = read() + (rel ? y0 : 0);
      const c = prevCtrl ? { x: 2 * x0 - prevCtrl.x, y: 2 * y0 - prevCtrl.y } : { x: x0, y: y0 };
      segs.push({ t: "C", x1: c.x, y1: c.y, x2, y2, x, y });
      prevCtrl = { x: x2, y: y2 };
      cx = x;
      cy = y;
    } else if (op === "q") {
      const x1 = read() + (rel ? x0 : 0);
      const y1 = read() + (rel ? y0 : 0);
      const x = read() + (rel ? x0 : 0);
      const y = read() + (rel ? y0 : 0);
      segs.push({ t: "Q", x1, y1, x, y });
      prevCtrl = { x: x1, y: y1 };
      cx = x;
      cy = y;
    } else if (op === "a") {
      read(); read(); read(); read(); read();
      const x = read() + (rel ? x0 : 0);
      const y = read() + (rel ? y0 : 0);
      segs.push({ t: "L", x, y });
      prevCtrl = null;
      cx = x;
      cy = y;
    }
  }
  return segs;
}

const fmt = (n: number) => {
  if (!Number.isFinite(n)) return "0";
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
};

/** Собрать d из абсолютных сегментов. */
export function serializePath(segs: Seg[]): string {
  let s = "";
  for (const g of segs) {
    if (g.t === "M") s += `M${fmt(g.x)} ${fmt(g.y)}`;
    else if (g.t === "L") s += `L${fmt(g.x)} ${fmt(g.y)}`;
    else if (g.t === "C") s += `C${fmt(g.x1)} ${fmt(g.y1)} ${fmt(g.x2)} ${fmt(g.y2)} ${fmt(g.x)} ${fmt(g.y)}`;
    else if (g.t === "Q") s += `Q${fmt(g.x1)} ${fmt(g.y1)} ${fmt(g.x)} ${fmt(g.y)}`;
    else s += "Z";
  }
  return s;
}

function mapPoint(m: Mat, x: number, y: number): Point {
  return apply(m, { x, y });
}

export function transformSegs(segs: Seg[], m: Mat): Seg[] {
  return segs.map((g) => {
    if (g.t === "Z") return g;
    if (g.t === "M" || g.t === "L") {
      const p = mapPoint(m, g.x, g.y);
      return { t: g.t, x: p.x, y: p.y };
    }
    if (g.t === "C") {
      const a = mapPoint(m, g.x1, g.y1);
      const b = mapPoint(m, g.x2, g.y2);
      const p = mapPoint(m, g.x, g.y);
      return { t: "C", x1: a.x, y1: a.y, x2: b.x, y2: b.y, x: p.x, y: p.y };
    }
    const a = mapPoint(m, g.x1, g.y1);
    const p = mapPoint(m, g.x, g.y);
    return { t: "Q", x1: a.x, y1: a.y, x: p.x, y: p.y };
  });
}

export function transformPath(d: string, m: Mat): string {
  return serializePath(transformSegs(parsePath(d), m));
}

function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number) {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

/** Корни производной кубической Безье на (0,1) — экстремумы координаты. */
function cubicExtrema(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = 3 * (-p0 + 3 * p1 - 3 * p2 + p3);
  const b = 6 * (p0 - 2 * p1 + p2);
  const c = 3 * (p1 - p0);
  const out: number[] = [];
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) > 1e-9) {
      const t = -c / b;
      if (t > 0 && t < 1) out.push(t);
    }
    return out;
  }
  const disc = b * b - 4 * a * c;
  if (disc < 0) return out;
  const s = Math.sqrt(disc);
  for (const t of [(-b + s) / (2 * a), (-b - s) / (2 * a)]) if (t > 0 && t < 1) out.push(t);
  return out;
}

function expand(b: { minX: number; minY: number; maxX: number; maxY: number }, x: number, y: number) {
  b.minX = Math.min(b.minX, x);
  b.minY = Math.min(b.minY, y);
  b.maxX = Math.max(b.maxX, x);
  b.maxY = Math.max(b.maxY, y);
}

export function pathBounds(segs: Seg[]): BBox | null {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let any = false;
  for (const g of segs) {
    if (g.t === "M") {
      cx = sx = g.x;
      cy = sy = g.y;
      expand(b, g.x, g.y);
      any = true;
    } else if (g.t === "L") {
      expand(b, g.x, g.y);
      cx = g.x;
      cy = g.y;
      any = true;
    } else if (g.t === "Q") {
      // квадратичная как кубическая
      const c1x = cx + (2 / 3) * (g.x1 - cx);
      const c1y = cy + (2 / 3) * (g.y1 - cy);
      const c2x = g.x + (2 / 3) * (g.x1 - g.x);
      const c2y = g.y + (2 / 3) * (g.y1 - g.y);
      for (const t of cubicExtrema(cx, c1x, c2x, g.x)) expand(b, cubicAt(cx, c1x, c2x, g.x, t), cubicAt(cy, c1y, c2y, g.y, t));
      expand(b, g.x, g.y);
      cx = g.x;
      cy = g.y;
      any = true;
    } else if (g.t === "C") {
      const ts = [...cubicExtrema(cx, g.x1, g.x2, g.x), ...cubicExtrema(cy, g.y1, g.y2, g.y)];
      for (const t of ts) expand(b, cubicAt(cx, g.x1, g.x2, g.x, t), cubicAt(cy, g.y1, g.y2, g.y, t));
      expand(b, g.x, g.y);
      cx = g.x;
      cy = g.y;
      any = true;
    } else {
      cx = sx;
      cy = sy;
    }
  }
  if (!any) return null;
  return { x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY };
}

function distPointSeg(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function flattenCubic(p0: Point, p1: Point, p2: Point, p3: Point, tol: number, out: Point[], depth = 0) {
  if (depth > 12 || (distPointSeg(p1, p0, p3) <= tol && distPointSeg(p2, p0, p3) <= tol)) {
    out.push(p3);
    return;
  }
  const m = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const p01 = m(p0, p1);
  const p12 = m(p1, p2);
  const p23 = m(p2, p3);
  const p012 = m(p01, p12);
  const p123 = m(p12, p23);
  const mid = m(p012, p123);
  flattenCubic(p0, p01, p012, mid, tol, out, depth + 1);
  flattenCubic(mid, p123, p23, p3, tol, out, depth + 1);
}

/** Ломаные по подконтурам. tol — допуск спрямления Безье, px. */
export function flattenPath(segs: Seg[], tol = 0.5): Subpath[] {
  const out: Subpath[] = [];
  let cur: Point[] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let open = false;
  const flush = (closed: boolean) => {
    if (cur.length) out.push({ points: cur, closed });
    cur = [];
    open = false;
  };
  for (const g of segs) {
    if (g.t === "M") {
      if (open) flush(false);
      cx = sx = g.x;
      cy = sy = g.y;
      cur = [{ x: g.x, y: g.y }];
      open = true;
    } else if (g.t === "L") {
      cur.push({ x: g.x, y: g.y });
      cx = g.x;
      cy = g.y;
    } else if (g.t === "Q") {
      const c1 = { x: cx + (2 / 3) * (g.x1 - cx), y: cy + (2 / 3) * (g.y1 - cy) };
      const c2 = { x: g.x + (2 / 3) * (g.x1 - g.x), y: g.y + (2 / 3) * (g.y1 - g.y) };
      flattenCubic({ x: cx, y: cy }, c1, c2, { x: g.x, y: g.y }, tol, cur);
      cx = g.x;
      cy = g.y;
    } else if (g.t === "C") {
      flattenCubic({ x: cx, y: cy }, { x: g.x1, y: g.y1 }, { x: g.x2, y: g.y2 }, { x: g.x, y: g.y }, tol, cur);
      cx = g.x;
      cy = g.y;
    } else if (g.t === "Z") {
      if (cur.length && (cur[0].x !== cx || cur[0].y !== cy)) cur.push({ x: sx, y: sy });
      flush(true);
      cx = sx;
      cy = sy;
    }
  }
  if (open) flush(false);
  return out;
}

/** Сдвиг контура так, чтобы рамка начиналась в (0,0). Пустой путь → null. */
export function normalizePath(d: string): { d: string; x: number; y: number; w: number; h: number } | null {
  const segs = parsePath(d);
  const b = pathBounds(segs);
  if (!b || b.w < 1e-6 && b.h < 1e-6) {
    if (!b) return null;
  }
  const box = b ?? { x: 0, y: 0, w: 1, h: 1 };
  const w = Math.max(box.w, 1);
  const h = Math.max(box.h, 1);
  const moved = transformSegs(segs, [1, 0, 0, 1, -box.x, -box.y]);
  return { d: serializePath(moved), x: box.x, y: box.y, w, h };
}
