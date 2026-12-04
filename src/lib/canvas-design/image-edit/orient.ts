import { allocBuffer, cloneBuffer, pixel, sampleBilinearZero, setPixel, type ImageBuffer } from "./buffer";

/** Поворот по часовой на 90·turns. Пиксели переставляются без сглаживания. */
export function rotate90(src: ImageBuffer, turns: number): ImageBuffer {
  const t = ((turns % 4) + 4) % 4;
  if (t === 0) return cloneBuffer(src);
  const w = src.width;
  const h = src.height;
  if (t === 2) {
    const out = allocBuffer(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(out, w - 1 - x, h - 1 - y, pixel(src, x, y));
    return out;
  }
  const dw = h;
  const dh = w;
  const out = allocBuffer(dw, dh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = t === 1 ? h - 1 - y : y;
      const ny = t === 1 ? x : w - 1 - x;
      setPixel(out, nx, ny, pixel(src, x, y));
    }
  }
  return out;
}

/** axis x — зеркало слева направо, y — сверху вниз. */
export function flipBuffer(src: ImageBuffer, axis: "x" | "y"): ImageBuffer {
  const out = allocBuffer(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const nx = axis === "x" ? src.width - 1 - x : x;
      const ny = axis === "y" ? src.height - 1 - y : y;
      setPixel(out, nx, ny, pixel(src, x, y));
    }
  }
  return out;
}

/** 0/90/180/270 — точно. Остальные углы — новый кадр по bbox и билинейная выборка. По часовой. */
export function rotateBuffer(src: ImageBuffer, degrees: number): ImageBuffer {
  const d = ((degrees % 360) + 360) % 360;
  if (d < 1e-6 || Math.abs(d - 360) < 1e-6) return cloneBuffer(src);
  if (Math.abs(d - 90) < 1e-6) return rotate90(src, 1);
  if (Math.abs(d - 180) < 1e-6) return rotate90(src, 2);
  if (Math.abs(d - 270) < 1e-6) return rotate90(src, 3);
  const rad = (d * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const dw = Math.max(1, Math.round(src.width * c + src.height * s));
  const dh = Math.max(1, Math.round(src.width * s + src.height * c));
  const out = allocBuffer(dw, dh);
  const cx = src.width / 2;
  const cy = src.height / 2;
  const ocx = dw / 2;
  const ocy = dh / 2;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const dx = x + 0.5 - ocx;
      const dy = y + 0.5 - ocy;
      // обратный поворот (содержимое визуально по часовой)
      const sx = cx + dx * cos + dy * sin - 0.5;
      const sy = cy - dx * sin + dy * cos - 0.5;
      setPixel(out, x, y, sampleBilinearZero(src, sx, sy));
    }
  }
  return out;
}
