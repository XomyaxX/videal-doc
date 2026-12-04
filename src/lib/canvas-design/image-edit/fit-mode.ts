import { readCropPlace, type CropPlace } from "./crop-place";

/**
 * Режимы картинки на холсте: заполнить, вписать, обрезать, плитка.
 * Чистая геометрия, без Konva. Обрезка на холсте ручками — отдельно;
 * здесь только окно кадра (по умолчанию как «заполнить»).
 */

export type ImageFitMode = "fill" | "fit" | "crop" | "tile";

export type NormRect = { x: number; y: number; w: number; h: number };
export type SourceRect = { x: number; y: number; w: number; h: number };
export type NodeBox = { x: number; y: number; w: number; h: number };

export const TILE_SCALE_MIN = 1;
export const TILE_SCALE_MAX = 400;

export function imageFitMode(fit: unknown): ImageFitMode {
  if (fit === "fit" || fit === "crop" || fit === "tile" || fit === "fill") return fit;
  return "fill";
}

/** Проценты от исходного размера. Пустое и мусор — 100. */
export function tileScaleOf(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 100;
  return Math.min(TILE_SCALE_MAX, Math.max(TILE_SCALE_MIN, n));
}

/** Множитель узора Konva: 100% = один пиксель файла на один пиксель узла. */
export function tilePatternScale(value: unknown): number {
  return tileScaleOf(value) / 100;
}

export function readNormRect(value: unknown): NormRect | null {
  if (!value || typeof value !== "object") return null;
  const o = value as Record<string, unknown>;
  const x = Number(o.x);
  const y = Number(o.y);
  const w = Number(o.w);
  const h = Number(o.h);
  if (![x, y, w, h].every(Number.isFinite)) return null;
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

/** Cover: какое окно исходника заполняет узел целиком, по центру. */
export function coverSource(imgW: number, imgH: number, nodeW: number, nodeH: number): SourceRect {
  const iw = Math.max(1, imgW);
  const ih = Math.max(1, imgH);
  const nw = Math.max(1, nodeW);
  const nh = Math.max(1, nodeH);
  const k = Math.max(nw / iw, nh / ih);
  const w = nw / k;
  const h = nh / k;
  return { x: (iw - w) / 2, y: (ih - h) / 2, w, h };
}

/** Contain: куда лечь картинке целиком внутри узла. */
export function containBox(imgW: number, imgH: number, nodeW: number, nodeH: number): NodeBox {
  const iw = Math.max(1, imgW);
  const ih = Math.max(1, imgH);
  const nw = Math.max(1, nodeW);
  const nh = Math.max(1, nodeH);
  const k = Math.min(nw / iw, nh / ih);
  const w = iw * k;
  const h = ih * k;
  return { x: (nw - w) / 2, y: (nh - h) / 2, w, h };
}

/**
 * Окно обрезки в пикселях файла.
 * Без нормы — то же, что «заполнить». Норма 0..1 зажимается внутрь кадра.
 */
export function cropSource(imgW: number, imgH: number, nodeW: number, nodeH: number, norm: NormRect | null): SourceRect {
  if (!norm) return coverSource(imgW, imgH, nodeW, nodeH);
  const iw = Math.max(1, imgW);
  const ih = Math.max(1, imgH);
  let w = norm.w * iw;
  let h = norm.h * ih;
  w = Math.min(iw, Math.max(1, w));
  h = Math.min(ih, Math.max(1, h));
  const x = Math.min(Math.max(norm.x * iw, 0), iw - w);
  const y = Math.min(Math.max(norm.y * ih, 0), ih - h);
  return { x, y, w, h };
}

export type FrameCrop = { x: number; y: number; width: number; height: number };

export type DrawPlan =
  | { kind: "contain"; x: number; y: number; w: number; h: number }
  | { kind: "frame"; crop: FrameCrop }
  | { kind: "place"; place: CropPlace }
  | { kind: "tile"; scale: number };

export function imageDrawPlan(args: {
  fit: unknown;
  imgW: number;
  imgH: number;
  nodeW: number;
  nodeH: number;
  tileScale?: unknown;
  crop?: unknown;
}): DrawPlan {
  const mode = imageFitMode(args.fit);
  if (mode === "fit") {
    const box = containBox(args.imgW, args.imgH, args.nodeW, args.nodeH);
    return { kind: "contain", ...box };
  }
  if (mode === "tile") return { kind: "tile", scale: tilePatternScale(args.tileScale) };
  if (mode === "crop") {
    return { kind: "place", place: readCropPlace(args.crop, args.imgW, args.imgH, args.nodeW, args.nodeH) };
  }
  const src = coverSource(args.imgW, args.imgH, args.nodeW, args.nodeH);
  return { kind: "frame", crop: { x: src.x, y: src.y, width: src.w, height: src.h } };
}

export function drawPlanKey(plan: DrawPlan): string {
  if (plan.kind === "contain") return `contain:${plan.x}:${plan.y}:${plan.w}:${plan.h}`;
  if (plan.kind === "tile") return `tile:${plan.scale}`;
  if (plan.kind === "place") {
    const p = plan.place;
    return `place:${p.ox}:${p.oy}:${p.sw}:${p.sh}:${p.rotation}`;
  }
  return `frame:${plan.crop.x}:${plan.crop.y}:${plan.crop.width}:${plan.crop.height}`;
}
