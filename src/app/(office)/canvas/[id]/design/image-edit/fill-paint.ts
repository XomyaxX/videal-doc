import { quarterRotation } from "@/lib/canvas-design/image-edit/fill-image";

type Paintable = CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number };

/** Кадр, повёрнутый на 90° по часовой. 0° возвращает копию того же размера. */
export function paintQuarterTurn(img: Paintable, rotation: number): HTMLCanvasElement {
  const quarter = quarterRotation(rotation);
  const sw = img.naturalWidth || img.width || 1;
  const sh = img.naturalHeight || img.height || 1;
  const swap = quarter === 90 || quarter === 270;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, swap ? sh : sw);
  canvas.height = Math.max(1, swap ? sw : sh);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((quarter * Math.PI) / 180);
  ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);
  return canvas;
}
