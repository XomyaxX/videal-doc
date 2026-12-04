/**
 * Попадание по картинке: непрозрачные пиксели, а не весь прямоугольник.
 * Предпочтение — альфа в Konva (cache + drawHitFromCache); запасной путь — bbox непрозрачных пикселей.
 */
export const OPAQUE_ALPHA = 10;

export type AlphaBox = { x: number; y: number; w: number; h: number };

/** AABB пикселей с альфой выше порога (0–255). Нет непрозрачных — null. */
export function opaqueAlphaBounds(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  threshold = OPAQUE_ALPHA,
): AlphaBox | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Точка в координатах растра попадает в непрозрачный пиксель. */
export function pointHitsAlpha(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  threshold = OPAQUE_ALPHA,
): boolean {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= width || iy >= height) return false;
  return data[(iy * width + ix) * 4 + 3] > threshold;
}

/**
 * Перенос bbox пикселей исходника в координаты узла.
 * fill (по умолчанию) и crop — cover по центру; fit — contain по центру.
 */
export function mapImageBoxToNode(
  box: AlphaBox,
  imgW: number,
  imgH: number,
  nodeW: number,
  nodeH: number,
  fit: string | undefined,
): AlphaBox {
  const mode = fit ?? "fill";
  if (mode === "fit") {
    const k = Math.min(nodeW / Math.max(1, imgW), nodeH / Math.max(1, imgH));
    const ox = (nodeW - imgW * k) / 2;
    const oy = (nodeH - imgH * k) / 2;
    return { x: ox + box.x * k, y: oy + box.y * k, w: box.w * k, h: box.h * k };
  }
  const k = Math.max(nodeW / Math.max(1, imgW), nodeH / Math.max(1, imgH));
  const cw = nodeW / k;
  const ch = nodeH / k;
  const sx = (imgW - cw) / 2;
  const sy = (imgH - ch) / 2;
  const x1 = Math.max(box.x, sx);
  const y1 = Math.max(box.y, sy);
  const x2 = Math.min(box.x + box.w, sx + cw);
  const y2 = Math.min(box.y + box.h, sy + ch);
  if (x2 <= x1 || y2 <= y1) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: (x1 - sx) * k, y: (y1 - sy) * k, w: (x2 - x1) * k, h: (y2 - y1) * k };
}

