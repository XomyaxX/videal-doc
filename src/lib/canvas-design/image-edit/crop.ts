import { allocBuffer, pixel, sampleBilinear, setPixel, type ImageBuffer, type Px } from "./buffer";
import { rotateBuffer } from "./orient";
import type { Aspect } from "./types";

export function aspectRatio(kind: Aspect, imgW: number, imgH: number): number | null {
  if (kind === "free") return null;
  if (kind === "1:1") return 1;
  if (kind === "4:3") return 4 / 3;
  if (kind === "16:9") return 16 / 9;
  return imgW / Math.max(1, imgH);
}

export type CropRect = { x: number; y: number; w: number; h: number };

/** Прямоугольник нужной пропорции вокруг предложенного, целиком внутри кадра. */
export function fitCropRect(imgW: number, imgH: number, rect: CropRect, aspect: Aspect): CropRect {
  const W = Math.max(1, imgW);
  const H = Math.max(1, imgH);
  const x = Math.min(Math.max(rect.x, 0), W - 1);
  const y = Math.min(Math.max(rect.y, 0), H - 1);
  const w = Math.min(Math.max(rect.w, 1), W - x);
  const h = Math.min(Math.max(rect.h, 1), H - y);
  const ratio = aspectRatio(aspect, W, H);
  if (ratio == null) return { x, y, w, h };
  const cx = x + w / 2;
  const cy = y + h / 2;
  let nw = w;
  let nh = nw / ratio;
  if (nh > h) {
    nh = h;
    nw = nh * ratio;
  }
  if (nw > W) {
    nw = W;
    nh = nw / ratio;
  }
  if (nh > H) {
    nh = H;
    nw = nh * ratio;
  }
  let nx = cx - nw / 2;
  let ny = cy - nh / 2;
  if (nx < 0) nx = 0;
  if (ny < 0) ny = 0;
  if (nx + nw > W) nx = W - nw;
  if (ny + nh > H) ny = H - nh;
  return { x: nx, y: ny, w: nw, h: nh };
}

export function normRectToPixels(w: number, h: number, r: CropRect): CropRect {
  let x = Math.round(r.x * w);
  let y = Math.round(r.y * h);
  let rw = Math.max(1, Math.round(r.w * w));
  let rh = Math.max(1, Math.round(r.h * h));
  x = Math.max(0, Math.min(w - 1, x));
  y = Math.max(0, Math.min(h - 1, y));
  rw = Math.max(1, Math.min(w - x, rw));
  rh = Math.max(1, Math.min(h - y, rh));
  return { x, y, w: rw, h: rh };
}

/**
 * Откуда читать пиксель выхода (i, j) при повороте рамки.
 * Положительный угол — содержимое по часовой: точка задана как центр пикселя.
 */
export function cropSourcePoint(i: number, j: number, rect: CropRect, rotationDeg: number): { x: number; y: number } {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const px = rect.x + i + 0.5;
  const py = rect.y + j + 0.5;
  const rad = (-rotationDeg * Math.PI) / 180;
  const dx = px - cx;
  const dy = py - cy;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

function nearlyMultipleOf90(deg: number): boolean {
  return Math.abs(deg / 90 - Math.round(deg / 90)) < 1e-6;
}

export function cropBuffer(src: ImageBuffer, rect: CropRect, rotationDeg = 0): ImageBuffer {
  const x = Math.max(0, Math.round(rect.x));
  const y = Math.max(0, Math.round(rect.y));
  const w = Math.max(1, Math.min(src.width - x, Math.round(rect.w)));
  const h = Math.max(1, Math.min(src.height - y, Math.round(rect.h)));
  const box: CropRect = { x, y, w, h };
  if (Math.abs(rotationDeg) < 1e-6) {
    const out = allocBuffer(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) setPixel(out, i, j, pixel(src, x + i, y + j));
    return out;
  }
  if (nearlyMultipleOf90(rotationDeg) && x === 0 && y === 0 && w === src.width && h === src.height) {
    const turns = ((Math.round(rotationDeg / 90) % 4) + 4) % 4;
    return rotateBuffer(src, turns * 90);
  }
  const nearest = nearlyMultipleOf90(rotationDeg);
  const out = allocBuffer(w, h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const s = cropSourcePoint(i, j, box, rotationDeg);
      let p: Px;
      if (nearest) p = pixel(src, Math.floor(s.x), Math.floor(s.y));
      else p = sampleBilinear(src, s.x - 0.5, s.y - 0.5);
      setPixel(out, i, j, p);
    }
  }
  return out;
}
