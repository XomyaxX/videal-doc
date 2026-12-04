import { applyFigmaAdjustBuffer, type FigmaAdjust } from "@/lib/canvas-design/image-edit/figma-adjust";

const MAX_EDGE = 1200;

/** Уменьшенная копия с коррекцией. Длинная сторона не больше 1200, чтобы ползунок не замораживал UI. */
export function paintFigmaAdjust(img: CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }, adj: FigmaAdjust): HTMLCanvasElement {
  const sw = img.naturalWidth || img.width || 1;
  const sh = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, MAX_EDGE / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.drawImage(img, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  const out = applyFigmaAdjustBuffer({ width: w, height: h, data: image.data }, adj);
  if (out.data !== image.data) image.data.set(out.data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}
