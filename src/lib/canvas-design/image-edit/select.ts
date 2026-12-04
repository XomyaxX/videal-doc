import type { SelectionOp } from "./types";

/** Чёт-нечет, точка в многоугольнике. Координаты любые (в редакторе — доли 0..1). */
export function pointInPoly(x: number, y: number, pts: { x: number; y: number }[]): boolean {
  if (pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const yi = pts[i].y;
    const yj = pts[j].y;
    const intersect = yi > y !== yj > y && x < ((pts[j].x - pts[i].x) * (y - yi)) / (yj - yi) + pts[i].x;
    if (intersect) inside = !inside;
  }
  return inside;
}

function inside(u: number, v: number, op: SelectionOp): boolean {
  if (op.shape === "rect" && op.rect) {
    const r = op.rect;
    return u >= r.x && v >= r.y && u < r.x + r.w && v < r.y + r.h;
  }
  return pointInPoly(u, v, op.points ?? []);
}

/** 1 = пиксель в выделении (уже с инверсией). Центр пикселя. */
export function selectionMask(width: number, height: number, op: SelectionOp): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const on = inside(u, v, op);
      out[y * width + x] = (op.invert ? !on : on) ? 1 : 0;
    }
  }
  return out;
}

export function countMask(mask: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) n++;
  return n;
}
