import { allocBuffer, type ImageBuffer } from "./buffer";

/** Длинная сторона превью. 6000×4000 → 1600×1067, интерфейс не держит полный кадр. */
export const PREVIEW_MAX_EDGE = 1600;

export function previewSize(width: number, height: number, maxEdge = PREVIEW_MAX_EDGE): { width: number; height: number; scale: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const edge = Math.max(w, h);
  if (edge <= maxEdge) return { width: w, height: h, scale: 1 };
  const scale = maxEdge / edge;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scale };
}

/** Уменьшение усреднением блоков. Нужно воркеру и тестам; в UI превью рисует сам браузер. */
export function downscaleAverage(src: ImageBuffer, dstW: number, dstH: number): ImageBuffer {
  const dw = Math.max(1, Math.round(dstW));
  const dh = Math.max(1, Math.round(dstH));
  if (dw === src.width && dh === src.height) {
    return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
  }
  const out = allocBuffer(dw, dh);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * src.height) / dh);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * src.height) / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * src.width) / dw);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * src.width) / dw));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let yy = y0; yy < y1 && yy < src.height; yy++) {
        for (let xx = x0; xx < x1 && xx < src.width; xx++) {
          const i = (yy * src.width + xx) * 4;
          r += src.data[i];
          g += src.data[i + 1];
          b += src.data[i + 2];
          a += src.data[i + 3];
          n++;
        }
      }
      const o = (y * dw + x) * 4;
      const d = n || 1;
      out.data[o] = Math.round(r / d);
      out.data[o + 1] = Math.round(g / d);
      out.data[o + 2] = Math.round(b / d);
      out.data[o + 3] = Math.round(a / d);
    }
  }
  return out;
}
