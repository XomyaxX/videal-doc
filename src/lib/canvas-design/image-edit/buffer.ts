/** Кадр RGBA. Чистые функции, без DOM: и тесты, и браузер, и воркер. */

export type ImageBuffer = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};

export type Px = [number, number, number, number];

export function clamp8(n: number): number {
  if (n <= 0) return 0;
  if (n >= 255) return 255;
  return Math.round(n);
}

export function allocBuffer(width: number, height: number, fill?: Px): ImageBuffer {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const data = new Uint8ClampedArray(w * h * 4);
  if (fill) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill[0];
      data[i + 1] = fill[1];
      data[i + 2] = fill[2];
      data[i + 3] = fill[3];
    }
  }
  return { width: w, height: h, data };
}

export function cloneBuffer(src: ImageBuffer): ImageBuffer {
  return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
}

export function bufferFromPixels(width: number, height: number, px: number[]): ImageBuffer {
  if (px.length !== width * height * 4) throw new Error("длина пикселей не совпадает с размером");
  return { width, height, data: Uint8ClampedArray.from(px) };
}

export function pixel(src: ImageBuffer, x: number, y: number): Px {
  if (x < 0 || y < 0 || x >= src.width || y >= src.height) return [0, 0, 0, 0];
  const i = (y * src.width + x) * 4;
  return [src.data[i], src.data[i + 1], src.data[i + 2], src.data[i + 3]];
}

export function setPixel(src: ImageBuffer, x: number, y: number, p: Px) {
  if (x < 0 || y < 0 || x >= src.width || y >= src.height) return;
  const i = (y * src.width + x) * 4;
  src.data[i] = p[0];
  src.data[i + 1] = p[1];
  src.data[i + 2] = p[2];
  src.data[i + 3] = p[3];
}

export function samePixels(a: ImageBuffer, b: ImageBuffer): boolean {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

/** Билинейная выборка. Целые координаты — ровно этот пиксель. За краем — крайний пиксель. */
export function sampleBilinear(src: ImageBuffer, x: number, y: number): Px {
  const xc = Math.min(src.width - 1, Math.max(0, x));
  const yc = Math.min(src.height - 1, Math.max(0, y));
  const x0 = Math.floor(xc);
  const y0 = Math.floor(yc);
  const tx = xc - x0;
  const ty = yc - y0;
  const x1 = Math.min(src.width - 1, x0 + 1);
  const y1 = Math.min(src.height - 1, y0 + 1);
  const p00 = pixel(src, x0, y0);
  if (tx === 0 && ty === 0) return p00;
  const p10 = pixel(src, x1, y0);
  const p01 = pixel(src, x0, y1);
  const p11 = pixel(src, x1, y1);
  const out: Px = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const a = p00[c] + (p10[c] - p00[c]) * tx;
    const b = p01[c] + (p11[c] - p01[c]) * tx;
    out[c] = clamp8(a + (b - a) * ty);
  }
  return out;
}

/** За краем кадра — прозрачный. Нужно перспективе и повороту. */
export function sampleBilinearZero(src: ImageBuffer, x: number, y: number): Px {
  if (x < -0.001 || y < -0.001 || x > src.width - 1 + 0.001 || y > src.height - 1 + 0.001) return [0, 0, 0, 0];
  return sampleBilinear(src, x, y);
}
