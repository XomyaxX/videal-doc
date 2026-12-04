/**
 * Заливка картинкой у фигуры. Поля лежат на самой заливке, файл не меняется.
 * Пикер типа добавляет поток B: панель читает fills[i], когда type === "image".
 */

import type { Paint } from "@/lib/canvas-ydoc";
import { figmaAdjustIsZero, type FigmaAdjust } from "./figma-adjust";
import { imageDrawPlan, imageFitMode, tileScaleOf, type DrawPlan, type ImageFitMode } from "./fit-mode";
import type { CropPlace } from "./crop-place";

export type ImageFill = {
  assetId: string;
  fit: ImageFitMode;
  /** Проценты плитки, уже зажатые. Пустое поле в документе = 100. */
  tileScale: number;
  /** 0, 90, 180 или 270. По часовой. */
  rotation: number;
  crop: unknown;
  adjustments: unknown;
  opacity: number;
  visible: boolean;
};

export type ImageFillPatch = {
  fit?: ImageFitMode;
  tileScale?: number;
  fillRotation?: number;
  adjustments?: FigmaAdjust | null;
  imageCrop?: CropPlace | null;
};

/** Четверть оборота. Мусор и пустое — 0. */
export function quarterRotation(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 0;
  const q = Math.round(n / 90);
  return (((q % 4) + 4) % 4) * 90;
}

export function nextFillRotation(current: unknown, delta: number): number {
  return quarterRotation(quarterRotation(current) + delta);
}

/** Размер кадра после поворота на 90°. Чётные четверти размер не меняют. */
export function orientedPixelSize(imgW: number, imgH: number, rotation: number): { w: number; h: number } {
  const r = quarterRotation(rotation);
  const w = Math.max(1, imgW);
  const h = Math.max(1, imgH);
  if (r === 90 || r === 270) return { w: h, h: w };
  return { w, h };
}

function unitOpacity(value: unknown): number {
  const n = typeof value === "number" ? value : 1;
  if (!Number.isFinite(n)) return 1;
  return Math.min(1, Math.max(0, n));
}

export function readImageFill(value: unknown): ImageFill | null {
  if (!value || typeof value !== "object") return null;
  const o = value as Record<string, unknown>;
  if (o.type !== "image") return null;
  return {
    assetId: typeof o.assetId === "string" ? o.assetId : "",
    fit: imageFitMode(o.fit),
    tileScale: tileScaleOf(o.tileScale),
    rotation: quarterRotation(o.fillRotation),
    crop: o.imageCrop,
    adjustments: o.adjustments,
    opacity: unitOpacity(o.opacity),
    visible: o.visible !== false,
  };
}

/**
 * Укладка уже повёрнутого кадра. imgW/imgH — пиксели файла до поворота.
 * Свой imageCrop (доли узла) не пересчитывается.
 */
export function imageFillDrawPlan(args: {
  fill: ImageFill;
  imgW: number;
  imgH: number;
  nodeW: number;
  nodeH: number;
}): DrawPlan {
  const size = orientedPixelSize(args.imgW, args.imgH, args.fill.rotation);
  return imageDrawPlan({
    fit: args.fill.fit,
    imgW: size.w,
    imgH: size.h,
    nodeW: args.nodeW,
    nodeH: args.nodeH,
    tileScale: args.fill.tileScale,
    crop: args.fill.crop,
  });
}

/** Новый массив заливок. Чужой тип и чужой индекс не трогает. Входной массив не меняется. */
export function patchImageFill(fills: readonly unknown[] | undefined, index: number, patch: ImageFillPatch): { fills: Paint[] } | null {
  if (!Array.isArray(fills) || index < 0 || index >= fills.length) return null;
  const cur = fills[index];
  if (!cur || typeof cur !== "object") return null;
  const rec = cur as Record<string, unknown>;
  if (rec.type !== "image") return null;
  const next: Record<string, unknown> = { ...rec };
  if (patch.fit) next.fit = imageFitMode(patch.fit);
  if (patch.tileScale !== undefined) {
    const s = tileScaleOf(patch.tileScale);
    if (s === 100) delete next.tileScale;
    else next.tileScale = s;
  }
  if (patch.fillRotation !== undefined) {
    const r = quarterRotation(patch.fillRotation);
    if (r === 0) delete next.fillRotation;
    else next.fillRotation = r;
  }
  if ("adjustments" in patch) {
    if (patch.adjustments && !figmaAdjustIsZero(patch.adjustments)) next.adjustments = patch.adjustments;
    else delete next.adjustments;
  }
  if ("imageCrop" in patch) {
    if (patch.imageCrop) next.imageCrop = patch.imageCrop;
    else delete next.imageCrop;
  }
  const copy = fills.map((item, i) => (i === index ? next : item));
  return { fills: copy as Paint[] };
}
