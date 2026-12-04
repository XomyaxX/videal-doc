import { cloneBuffer, type ImageBuffer } from "./buffer";
import type { BrushOp, Rgba } from "./types";

function falloff(dist: number, radius: number, hardness: number): number {
  if (radius <= 0 || dist > radius) return 0;
  const t = 1 - dist / radius;
  const soft = t * t * (3 - 2 * t);
  const h = Math.min(1, Math.max(0, hardness));
  return h + soft * (1 - h);
}

/** Покрытие штриха 0..1. Повторные штампы не суммируются — берётся максимум. */
export function strokeCoverage(width: number, height: number, stroke: Pick<BrushOp, "size" | "hardness" | "opacity" | "points">): Float32Array {
  const cov = new Float32Array(width * height);
  const pts = stroke.points;
  if (!pts.length || stroke.opacity <= 0) return cov;
  const radius = Math.max(0.5, stroke.size * Math.min(width, height));
  const opacity = Math.min(1, Math.max(0, stroke.opacity));
  const toPx = (p: { x: number; y: number }) => ({ x: p.x * (width - 1), y: p.y * (height - 1) });
  const stamps: { x: number; y: number }[] = [];
  let prev = toPx(pts[0]);
  stamps.push(prev);
  const step = Math.max(0.5, radius * 0.35);
  for (let i = 1; i < pts.length; i++) {
    const p = toPx(pts[i]);
    const dist = Math.hypot(p.x - prev.x, p.y - prev.y);
    const n = Math.max(1, Math.ceil(dist / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      stamps.push({ x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t });
    }
    prev = p;
  }
  const r = Math.ceil(radius);
  for (const s of stamps) {
    const x0 = Math.max(0, Math.floor(s.x - r));
    const y0 = Math.max(0, Math.floor(s.y - r));
    const x1 = Math.min(width - 1, Math.ceil(s.x + r));
    const y1 = Math.min(height - 1, Math.ceil(s.y + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - s.x, y - s.y);
        const f = falloff(d, radius, stroke.hardness) * opacity;
        if (f <= 0) continue;
        const i = y * width + x;
        if (f > cov[i]) cov[i] = f;
      }
    }
  }
  return cov;
}

function blendPixel(data: Uint8ClampedArray, i: number, color: Rgba, cover: number) {
  const sa = Math.min(1, Math.max(0, cover)) * Math.min(1, Math.max(0, color.a));
  if (sa <= 0) return;
  const di = i * 4;
  const da = data[di + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) {
    data[di] = data[di + 1] = data[di + 2] = data[di + 3] = 0;
    return;
  }
  const sr = color.r;
  const sg = color.g;
  const sb = color.b;
  data[di] = Math.round((sr * sa + data[di] * da * (1 - sa)) / outA);
  data[di + 1] = Math.round((sg * sa + data[di + 1] * da * (1 - sa)) / outA);
  data[di + 2] = Math.round((sb * sa + data[di + 2] * da * (1 - sa)) / outA);
  data[di + 3] = Math.round(outA * 255);
}

/**
 * Ластик поднимает маску (RGB не трогает). Восстановление снижает маску и возвращает пиксель к origin.
 * Кисть рисует в image. Маска живёт отдельно.
 */
export function applyCoverage(image: ImageBuffer, origin: ImageBuffer, mask: Float32Array, stroke: BrushOp, coverage: Float32Array) {
  const n = image.width * image.height;
  const color = stroke.color ?? { r: 0, g: 0, b: 0, a: 1 };
  for (let i = 0; i < n; i++) {
    const c = coverage[i];
    if (c <= 0) continue;
    if (stroke.mode === "erase") {
      if (c > mask[i]) mask[i] = c;
    } else if (stroke.mode === "restore") {
      mask[i] *= 1 - c;
      const di = i * 4;
      for (let k = 0; k < 4; k++) {
        image.data[di + k] = Math.round(image.data[di + k] * (1 - c) + origin.data[di + k] * c);
      }
    } else {
      blendPixel(image.data, i, color, c);
    }
  }
}

/** Альфа выхода = альфа кадра × (1 − маска). RGB как в кадре. */
export function compositeMask(image: ImageBuffer, mask: Float32Array): ImageBuffer {
  const out = cloneBuffer(image);
  const n = image.width * image.height;
  for (let i = 0; i < n; i++) {
    const keep = 1 - Math.min(1, Math.max(0, mask[i] || 0));
    out.data[i * 4 + 3] = Math.round(out.data[i * 4 + 3] * keep);
  }
  return out;
}

/** RLE пар (значение 0..255, длина). Мягкий край кисти квантуется. */
export function encodeMaskRle(mask: Float32Array): number[] {
  const runs: number[] = [];
  const q = (t: number) => Math.max(0, Math.min(255, Math.round(Math.min(1, Math.max(0, t)) * 255)));
  let i = 0;
  while (i < mask.length) {
    const v = q(mask[i]);
    let j = i + 1;
    while (j < mask.length && q(mask[j]) === v) j++;
    runs.push(v, j - i);
    i = j;
  }
  return runs;
}

export function decodeMaskRle(runs: number[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let at = 0;
  for (let i = 0; i + 1 < runs.length && at < length; i += 2) {
    const v = runs[i];
    const n = runs[i + 1];
    for (let k = 0; k < n && at < length; k++) out[at++] = v;
  }
  return out;
}
