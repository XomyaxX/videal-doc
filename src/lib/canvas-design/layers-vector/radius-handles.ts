/**
 * Ручки скругления углов прямоугольника, фрейма и картинки.
 * Порядок как в инспекторе: 0 ↖, 1 ↗, 2 ↘, 3 ↙.
 * Радиус — среднее смещение указателя от угла по двум сторонам внутрь фигуры.
 */
import type { NodeData } from "@/lib/canvas-ydoc";
import type { Point } from "@/lib/canvas-ydoc";

export type RadiusCorner = 0 | 1 | 2 | 3;
export type Radii = [number, number, number, number];

const CAP = 100000;

function finite(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0;
}

export function readRadii(n: { cornerRadius?: unknown }): Radii {
  const r = n.cornerRadius;
  if (!Array.isArray(r)) return [0, 0, 0, 0];
  return [finite(r[0]), finite(r[1]), finite(r[2]), finite(r[3])];
}

export function radiusPatch(r: Radii): Partial<NodeData> {
  const c = (v: number) => Math.round(Math.min(CAP, finite(v)) * 100) / 100;
  return { cornerRadius: [c(r[0]), c(r[1]), c(r[2]), c(r[3])] };
}

/** Сколько ещё можно добавить этому углу, не залезая на соседние. */
export function maxCorner(w: number, h: number, radii: Radii, corner: RadiusCorner): number {
  if (!(w > 0) || !(h > 0)) return 0;
  const [tl, tr, br, bl] = radii;
  const room =
    corner === 0 ? Math.min(w - tr, h - bl) : corner === 1 ? Math.min(w - tl, h - br) : corner === 2 ? Math.min(w - bl, h - tr) : Math.min(w - br, h - tl);
  return Math.max(0, room);
}

/** 0 у самого угла. На диагонали (r, r) внутрь возвращает r. */
export function radiusFromPointer(w: number, h: number, corner: RadiusCorner, local: Point): number {
  const ox = corner === 0 || corner === 3 ? 0 : w;
  const oy = corner === 0 || corner === 1 ? 0 : h;
  const sx = corner === 0 || corner === 3 ? 1 : -1;
  const sy = corner === 0 || corner === 1 ? 1 : -1;
  const raw = ((local.x - ox) * sx + (local.y - oy) * sy) / 2;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, raw);
}

export function radiusDrag(w: number, h: number, radii: Radii, corner: RadiusCorner, local: Point): Radii {
  const next = Math.min(maxCorner(w, h, radii, corner), radiusFromPointer(w, h, corner, local));
  const out: Radii = [radii[0], radii[1], radii[2], radii[3]];
  out[corner] = next;
  return out;
}

/** Точка ручки в локальных координатах. Нулевой радиус сдвигается внутрь, чтобы не сесть на якорь трансформера. */
export function radiusHandleLocal(w: number, h: number, corner: RadiusCorner, radius: number, minInset: number): Point {
  const room = Math.max(0, Math.min(w, h));
  const along = Math.min(room, Math.max(0, radius, Math.min(minInset, room)));
  return {
    x: corner === 0 || corner === 3 ? along : w - along,
    y: corner === 0 || corner === 1 ? along : h - along,
  };
}

export function pickRadiusHandle(
  world: Point,
  handles: { corner: RadiusCorner; x: number; y: number }[],
  scale: number,
  radiusPx = 10,
): RadiusCorner | null {
  const s = scale > 0 ? scale : 1;
  let best: { corner: RadiusCorner; d: number } | null = null;
  for (const h of handles) {
    const d = Math.hypot(world.x - h.x, world.y - h.y) * s;
    if (d <= radiusPx && (!best || d < best.d)) best = { corner: h.corner, d };
  }
  return best?.corner ?? null;
}
