import { allocBuffer, clamp8, cloneBuffer, type ImageBuffer } from "./buffer";
import { adjustIsZero, type AdjustOp } from "./types";

const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === R) h = ((G - B) / d + (G < B ? 6 : 0)) * 60;
  else if (max === G) h = ((B - R) / d + 2) * 60;
  else h = ((R - G) / d + 4) * 60;
  return { h, s, l };
}

function hue2rgb(p: number, q: number, t: number): number {
  let x = t;
  if (x < 0) x += 1;
  if (x > 1) x -= 1;
  if (x < 1 / 6) return p + (q - p) * 6 * x;
  if (x < 1 / 2) return q;
  if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
  return p;
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const H = ((h % 360) + 360) % 360;
  if (s <= 0) {
    const v = clamp8(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hk = H / 360;
  return [clamp8(hue2rgb(p, q, hk + 1 / 3) * 255), clamp8(hue2rgb(p, q, hk) * 255), clamp8(hue2rgb(p, q, hk - 1 / 3) * 255)];
}

/**
 * Один пиксель, без соседства (размытие и резкость — отдельные проходы).
 * Порядок: экспозиция, яркость, контраст, температура, тон, насыщенность. Альфа не меняется.
 */
export function adjustPixel(
  r: number,
  g: number,
  b: number,
  a: number,
  op: Pick<AdjustOp, "brightness" | "contrast" | "saturation" | "exposure" | "temperature" | "hue">,
): [number, number, number, number] {
  const stops = op.exposure / 50;
  const exp = stops === 0 ? 1 : 2 ** stops;
  let R = r * exp;
  let G = g * exp;
  let B = b * exp;
  const add = Math.round((op.brightness * 255) / 100);
  R += add;
  G += add;
  B += add;
  const f = (100 + op.contrast) / 100;
  R = (R - 128) * f + 128;
  G = (G - 128) * f + 128;
  B = (B - 128) * f + 128;
  R += op.temperature;
  B -= op.temperature;
  R = clamp8(R);
  G = clamp8(G);
  B = clamp8(B);
  if (op.hue) {
    const hsl = rgbToHsl(R, G, B);
    const rgb = hslToRgb(hsl.h + op.hue, hsl.s, hsl.l);
    R = rgb[0];
    G = rgb[1];
    B = rgb[2];
  }
  const k = (100 + op.saturation) / 100;
  if (k !== 1) {
    const y = LUMA_R * R + LUMA_G * G + LUMA_B * B;
    R = clamp8(y + (R - y) * k);
    G = clamp8(y + (G - y) * k);
    B = clamp8(y + (B - y) * k);
  }
  return [R, G, B, a];
}

/**
 * Прямоугольное размытие. Край кадра повторяется, делитель всегда 2r+1.
 * Сумма по префиксу: радиус в сотни пикселей не зависает на полном кадре.
 * Радиус 0 — копия. Проход по строкам, затем по столбцам.
 */
export function boxBlur(src: ImageBuffer, radius: number): ImageBuffer {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return cloneBuffer(src);
  const { width: w, height: h, data } = src;
  const win = r * 2 + 1;
  const tmp = new Float64Array(w * h * 4);
  const pref = new Float64Array((w + 1) * 4);
  for (let y = 0; y < h; y++) {
    pref.fill(0);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const p = (x + 1) * 4;
      const q = x * 4;
      pref[p] = pref[q] + data[i];
      pref[p + 1] = pref[q + 1] + data[i + 1];
      pref[p + 2] = pref[q + 2] + data[i + 2];
      pref[p + 3] = pref[q + 3] + data[i + 3];
    }
    for (let x = 0; x < w; x++) {
      let left = x - r;
      let right = x + r;
      let rs = 0;
      let gs = 0;
      let bs = 0;
      let as = 0;
      if (left < 0) {
        const edge = y * w * 4;
        const n = -left;
        rs += data[edge] * n;
        gs += data[edge + 1] * n;
        bs += data[edge + 2] * n;
        as += data[edge + 3] * n;
        left = 0;
      }
      if (right > w - 1) {
        const edge = (y * w + (w - 1)) * 4;
        const n = right - (w - 1);
        rs += data[edge] * n;
        gs += data[edge + 1] * n;
        bs += data[edge + 2] * n;
        as += data[edge + 3] * n;
        right = w - 1;
      }
      const a = (right + 1) * 4;
      const b = left * 4;
      const o = (y * w + x) * 4;
      tmp[o] = (rs + pref[a] - pref[b]) / win;
      tmp[o + 1] = (gs + pref[a + 1] - pref[b + 1]) / win;
      tmp[o + 2] = (bs + pref[a + 2] - pref[b + 2]) / win;
      tmp[o + 3] = (as + pref[a + 3] - pref[b + 3]) / win;
    }
  }
  const out = allocBuffer(w, h);
  const vpref = new Float64Array((h + 1) * 4);
  for (let x = 0; x < w; x++) {
    vpref.fill(0);
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      const p = (y + 1) * 4;
      const q = y * 4;
      vpref[p] = vpref[q] + tmp[i];
      vpref[p + 1] = vpref[q + 1] + tmp[i + 1];
      vpref[p + 2] = vpref[q + 2] + tmp[i + 2];
      vpref[p + 3] = vpref[q + 3] + tmp[i + 3];
    }
    for (let y = 0; y < h; y++) {
      let top = y - r;
      let bot = y + r;
      let rs = 0;
      let gs = 0;
      let bs = 0;
      let as = 0;
      if (top < 0) {
        const edge = x * 4;
        const n = -top;
        rs += tmp[edge] * n;
        gs += tmp[edge + 1] * n;
        bs += tmp[edge + 2] * n;
        as += tmp[edge + 3] * n;
        top = 0;
      }
      if (bot > h - 1) {
        const edge = ((h - 1) * w + x) * 4;
        const n = bot - (h - 1);
        rs += tmp[edge] * n;
        gs += tmp[edge + 1] * n;
        bs += tmp[edge + 2] * n;
        as += tmp[edge + 3] * n;
        bot = h - 1;
      }
      const a = (bot + 1) * 4;
      const b = top * 4;
      const o = (y * w + x) * 4;
      out.data[o] = Math.round((rs + vpref[a] - vpref[b]) / win);
      out.data[o + 1] = Math.round((gs + vpref[a + 1] - vpref[b + 1]) / win);
      out.data[o + 2] = Math.round((bs + vpref[a + 2] - vpref[b + 2]) / win);
      out.data[o + 3] = Math.round((as + vpref[a + 3] - vpref[b + 3]) / win);
    }
  }
  return out;
}

/** Нерезкая маска: src + amount * (src − blur). amount 0..1. */
export function sharpen(src: ImageBuffer, amount: number, radius = 1): ImageBuffer {
  if (amount <= 0) return cloneBuffer(src);
  const a = Math.min(1, amount);
  const blurred = boxBlur(src, radius);
  const out = allocBuffer(src.width, src.height);
  for (let i = 0; i < src.data.length; i++) out.data[i] = clamp8(src.data[i] + a * (src.data[i] - blurred.data[i]));
  return out;
}

export function adjustBuffer(src: ImageBuffer, op: AdjustOp): ImageBuffer {
  if (adjustIsZero(op)) return cloneBuffer(src);
  let out = allocBuffer(src.width, src.height);
  const color = op.brightness !== 0 || op.contrast !== 0 || op.saturation !== 0 || op.exposure !== 0 || op.temperature !== 0 || op.hue !== 0;
  if (!color) out = cloneBuffer(src);
  else {
    for (let i = 0; i < src.data.length; i += 4) {
      const px = adjustPixel(src.data[i], src.data[i + 1], src.data[i + 2], src.data[i + 3], op);
      out.data[i] = px[0];
      out.data[i + 1] = px[1];
      out.data[i + 2] = px[2];
      out.data[i + 3] = px[3];
    }
  }
  if (op.blur) {
    const radius = (op.blur / 100) * Math.min(src.width, src.height);
    out = boxBlur(out, radius);
  }
  if (op.sharpness) {
    const radius = Math.max(1, Math.round(Math.min(out.width, out.height) * 0.001));
    out = sharpen(out, op.sharpness / 100, radius);
  }
  return out;
}
