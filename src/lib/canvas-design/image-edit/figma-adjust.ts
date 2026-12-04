/**
 * Семь ползунков инспектора, как в справке Figma.
 * Поле узла adjustments, без нового файла. Порядок пикселя:
 * экспозиция, контраст, температура, тонирование, света, тени, насыщенность.
 * Тонирование: плюс — пурпур (R и B вверх, G вниз), минус — зелёный.
 */

import { clamp8, type ImageBuffer } from "./buffer";

export type FigmaAdjust = {
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
};

export const FIGMA_ADJUST_ZERO: FigmaAdjust = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
};

const KEYS = ["exposure", "contrast", "saturation", "temperature", "tint", "highlights", "shadows"] as const;

const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;

function clampSlider(n: number): number {
  if (n < -100) return -100;
  if (n > 100) return 100;
  return n;
}

export function readFigmaAdjust(value: unknown): FigmaAdjust {
  const out: FigmaAdjust = { ...FIGMA_ADJUST_ZERO };
  if (!value || typeof value !== "object") return out;
  const o = value as Record<string, unknown>;
  for (const k of KEYS) {
    const n = typeof o[k] === "number" ? o[k] : Number(o[k]);
    if (!Number.isFinite(n)) continue;
    out[k] = clampSlider(n);
  }
  return out;
}

export function figmaAdjustIsZero(a: FigmaAdjust): boolean {
  return KEYS.every((k) => a[k] === 0);
}

export function figmaAdjustKey(a: FigmaAdjust): string {
  return KEYS.map((k) => a[k]).join(",");
}

/** Пустая коррекция снимает поле, иначе пишет объект. */
export function figmaAdjustPatch(a: FigmaAdjust): { adjustments: FigmaAdjust | undefined } {
  if (figmaAdjustIsZero(a)) return { adjustments: undefined };
  const out: FigmaAdjust = { ...FIGMA_ADJUST_ZERO };
  for (const k of KEYS) out[k] = clampSlider(a[k]);
  return { adjustments: out };
}

export function figmaAdjustPixel(r: number, g: number, b: number, a: number, adj: FigmaAdjust): [number, number, number, number] {
  if (figmaAdjustIsZero(adj)) return [clamp8(r), clamp8(g), clamp8(b), a];
  const exp = adj.exposure === 0 ? 1 : 2 ** (adj.exposure / 50);
  let R = r * exp;
  let G = g * exp;
  let B = b * exp;
  const f = (100 + adj.contrast) / 100;
  R = (R - 128) * f + 128;
  G = (G - 128) * f + 128;
  B = (B - 128) * f + 128;
  R += adj.temperature;
  B -= adj.temperature;
  R += adj.tint;
  G -= adj.tint;
  B += adj.tint;
  R = clamp8(R);
  G = clamp8(G);
  B = clamp8(B);
  const l = (LUMA_R * R + LUMA_G * G + LUMA_B * B) / 255;
  if (adj.highlights) {
    const d = (adj.highlights / 100) * 255 * l * l;
    R += d;
    G += d;
    B += d;
  }
  if (adj.shadows) {
    const s = 1 - l;
    const d = (adj.shadows / 100) * 255 * s * s;
    R += d;
    G += d;
    B += d;
  }
  const k = (100 + adj.saturation) / 100;
  if (k !== 1) {
    const y = LUMA_R * R + LUMA_G * G + LUMA_B * B;
    R = y + (R - y) * k;
    G = y + (G - y) * k;
    B = y + (B - y) * k;
  }
  return [clamp8(R), clamp8(G), clamp8(B), a];
}

/** Новый буфер. Байты src не меняются. Ноль — тот же объект. */
export function applyFigmaAdjustBuffer(src: ImageBuffer, adj: FigmaAdjust): ImageBuffer {
  if (figmaAdjustIsZero(adj)) return src;
  const data = new Uint8ClampedArray(src.data.length);
  for (let i = 0; i < src.data.length; i += 4) {
    const px = figmaAdjustPixel(src.data[i], src.data[i + 1], src.data[i + 2], src.data[i + 3], adj);
    data[i] = px[0];
    data[i + 1] = px[1];
    data[i + 2] = px[2];
    data[i + 3] = px[3];
  }
  return { width: src.width, height: src.height, data };
}
