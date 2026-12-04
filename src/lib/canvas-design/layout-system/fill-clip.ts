/**
 * Клип заливки по скруглению. Угловой и ромб раньше получали только одно число
 * (массив радиусов обнулялся) и клип ставился на Group, из‑за чего тень обрезалась.
 */
export type CornerRadii = [number, number, number, number];

function finite(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0;
}

export function asCorners(corner: number | number[] | undefined | null): CornerRadii {
  if (typeof corner === "number") {
    const r = finite(corner);
    return [r, r, r, r];
  }
  if (Array.isArray(corner) && corner.length >= 4) {
    return [finite(corner[0]), finite(corner[1]), finite(corner[2]), finite(corner[3])];
  }
  return [0, 0, 0, 0];
}

/** cornerRadius для Konva.Rect/Image: одно число, если все углы равны. */
export function konvaCorner(corner: number | number[] | undefined | null): number | CornerRadii {
  const r = asCorners(corner);
  return r.every((v) => v === r[0]) ? r[0] : r;
}

export function clampCorners(w: number, h: number, corner: number | number[] | undefined | null): CornerRadii {
  let [tl, tr, br, bl] = asCorners(corner);
  const cap = (a: number, b: number, max: number): [number, number] => {
    const s = a + b;
    if (s <= max || max <= 0 || s <= 0) return [a, b];
    const k = max / s;
    return [a * k, b * k];
  };
  [tl, tr] = cap(tl, tr, Math.max(0, w));
  [bl, br] = cap(bl, br, Math.max(0, w));
  [tl, bl] = cap(tl, bl, Math.max(0, h));
  [tr, br] = cap(tr, br, Math.max(0, h));
  return [tl, tr, br, bl];
}

type PathCtx = {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void;
  ellipse?(x: number, y: number, rx: number, ry: number, rot: number, start: number, end: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  closePath(): void;
};

export function traceFillClip(ctx: PathCtx, w: number, h: number, corner: number | number[] | undefined | null, ellipse?: boolean): void {
  ctx.beginPath();
  const ww = Math.max(0, w);
  const hh = Math.max(0, h);
  if (ellipse && ctx.ellipse) {
    ctx.ellipse(ww / 2, hh / 2, ww / 2, hh / 2, 0, 0, Math.PI * 2);
    return;
  }
  const [tl, tr, br, bl] = clampCorners(ww, hh, corner);
  if (tl + tr + br + bl <= 0) {
    ctx.rect(0, 0, ww, hh);
    return;
  }
  ctx.moveTo(tl, 0);
  ctx.lineTo(Math.max(tl, ww - tr), 0);
  ctx.arcTo(ww, 0, ww, tr, tr);
  ctx.lineTo(ww, Math.max(tr, hh - br));
  ctx.arcTo(ww, hh, ww - br, hh, br);
  ctx.lineTo(Math.min(ww - br, bl), hh);
  ctx.arcTo(0, hh, 0, hh - bl, bl);
  ctx.lineTo(0, Math.min(hh - bl, tl));
  ctx.arcTo(0, 0, tl, 0, tl);
  ctx.closePath();
}
