/** Упрощение ломаной: Рамер–Дуглас–Пекер. Чистая функция, без DOM. */
import type { Point } from "@/lib/canvas-ydoc";

function distSeg(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-18) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdp(pts: Point[], eps: number): Point[] {
  if (pts.length < 3) return pts.slice();
  let max = 0;
  let idx = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distSeg(pts[i], a, b);
    if (d > max) {
      max = d;
      idx = i;
    }
  }
  if (max <= eps) return [a, b];
  const left = rdp(pts.slice(0, idx + 1), eps);
  const right = rdp(pts.slice(idx), eps);
  return left.slice(0, -1).concat(right);
}

/**
 * epsilon в тех же единицах, что и точки (px холста).
 * closed: контур замыкается, первая точка сохраняется и дублируется в конце.
 */
export function simplifyPath(points: Point[], epsilon: number, closed = false): Point[] {
  if (points.length === 0) return [];
  const eps = Math.max(0, epsilon);
  if (eps === 0) return points.slice();
  let pts = points.slice();
  if (closed && pts.length > 1) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) <= eps) pts = pts.slice(0, -1);
  }
  if (pts.length < 3) return closed && pts.length ? [...pts, { ...pts[0] }] : pts;
  if (!closed) return rdp(pts, eps);
  let far = 1;
  let max = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > max) {
      max = d;
      far = i;
    }
  }
  const left = rdp(pts.slice(0, far + 1), eps);
  const right = rdp(pts.slice(far).concat([pts[0]]), eps);
  const merged = left.slice(0, -1).concat(right);
  return merged;
}

/** Допуск карандаша в экранных пикселях. В координатах холста его делят на масштаб вида. */
export const PENCIL_SCREEN_PX = 1.25;

/** Ломаная карандаша → path от левого верхнего угла упрощённых точек. x/y — этот угол в тех же координатах, что и вход. */
export function pencilToPath(raw: Point[], epsilon: number): { d: string; x: number; y: number; w: number; h: number } | null {
  const pts = simplifyPath(raw, epsilon, false);
  if (pts.length < 2) return null;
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
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const fmt = (n: number) => String(Math.round(n * 1000) / 1000);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${fmt(p.x - minX)} ${fmt(p.y - minY)}`).join("");
  return { d, x: minX, y: minY, w, h };
}
