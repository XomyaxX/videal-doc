/**
 * Неразрушающая обрезка на холсте: картинка лежит в долях узла и крутится
 * вокруг своего центра. Файл не меняется. Старое окно {x,y,w,h} тоже читается.
 */

export type CropPlace = {
  /** Левый край картинки / ширина узла. Может быть отрицательным. */
  ox: number;
  oy: number;
  /** Ширина картинки на экране / ширина узла. */
  sw: number;
  sh: number;
  /** Градусы по часовой вокруг центра картинки. */
  rotation: number;
};

export type CropAspect = "free" | "1:1" | "4:3" | "16:9" | "source";
export type CropCorner = "nw" | "ne" | "sw" | "se";

const MIN_PX = 8;

export function normRotation(deg: number): number {
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped > 180 ? wrapped - 360 : wrapped;
}

export function cropAspectRatio(aspect: CropAspect, imgW: number, imgH: number): number | null {
  if (aspect === "free") return null;
  if (aspect === "1:1") return 1;
  if (aspect === "4:3") return 4 / 3;
  if (aspect === "16:9") return 16 / 9;
  return Math.max(1e-6, imgW) / Math.max(1, imgH);
}

/** Как «заполнить»: картинка покрывает узел, лишнее за краями. */
export function defaultCropPlace(imgW: number, imgH: number, nodeW: number, nodeH: number): CropPlace {
  const iw = Math.max(1, imgW);
  const ih = Math.max(1, imgH);
  const nw = Math.max(1, nodeW);
  const nh = Math.max(1, nodeH);
  const k = Math.max(nw / iw, nh / ih);
  const dw = iw * k;
  const dh = ih * k;
  return { ox: (nw - dw) / 2 / nw, oy: (nh - dh) / 2 / nh, sw: dw / nw, sh: dh / nh, rotation: 0 };
}

/** Окно исходника в пикселях → укладка. swPx — видимая ширина файла. */
export function sourceWindowToPlace(imgW: number, imgH: number, src: { x: number; y: number; w: number; h: number }): CropPlace {
  const swPx = Math.max(1, src.w);
  const shPx = Math.max(1, src.h);
  return {
    ox: -src.x / swPx || 0,
    oy: -src.y / shPx || 0,
    sw: Math.max(1, imgW) / swPx,
    sh: Math.max(1, imgH) / shPx,
    rotation: 0,
  };
}

function finite(n: number) {
  return Number.isFinite(n);
}

export function readCropPlace(value: unknown, imgW: number, imgH: number, nodeW: number, nodeH: number): CropPlace {
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    const ox = Number(o.ox);
    const oy = Number(o.oy);
    const sw = Number(o.sw);
    const sh = Number(o.sh);
    if (finite(ox) && finite(oy) && finite(sw) && finite(sh) && sw > 0 && sh > 0) {
      const rotation = Number(o.rotation);
      return { ox, oy, sw, sh, rotation: finite(rotation) ? rotation : 0 };
    }
    const x = Number(o.x);
    const y = Number(o.y);
    const w = Number(o.w);
    const h = Number(o.h);
    if (finite(x) && finite(y) && finite(w) && finite(h) && w > 0 && h > 0) {
      const iw = Math.max(1, imgW);
      const ih = Math.max(1, imgH);
      const pw = Math.min(iw, Math.max(1, w * iw));
      const ph = Math.min(ih, Math.max(1, h * ih));
      const px = Math.min(Math.max(x * iw, 0), iw - pw);
      const py = Math.min(Math.max(y * ih, 0), ih - ph);
      return sourceWindowToPlace(iw, ih, { x: px, y: py, w: pw, h: ph });
    }
  }
  return defaultCropPlace(imgW, imgH, nodeW, nodeH);
}

export function roundCropPlace(p: CropPlace): CropPlace {
  const r = (n: number) => Math.round(n * 10000) / 10000;
  return { ox: r(p.ox), oy: r(p.oy), sw: r(p.sw), sh: r(p.sh), rotation: Math.round(normRotation(p.rotation) * 100) / 100 };
}

/** Сдвиг в пикселях узла. */
export function moveCropPlace(place: CropPlace, dx: number, dy: number, nodeW: number, nodeH: number): CropPlace {
  const nw = Math.max(1, nodeW);
  const nh = Math.max(1, nodeH);
  return { ...place, ox: place.ox + dx / nw, oy: place.oy + dy / nh };
}

export function rotateCropPlace(place: CropPlace, deltaDeg: number): CropPlace {
  return { ...place, rotation: normRotation(place.rotation + deltaDeg) };
}

/** Приращение угла указателя, градусы по часовой (ось y вниз). */
export function pointerRotationDelta(cx: number, cy: number, x0: number, y0: number, x1: number, y1: number): number {
  const a0 = Math.atan2(y0 - cy, x0 - cx);
  const a1 = Math.atan2(y1 - cy, x1 - cx);
  return ((a1 - a0) * 180) / Math.PI;
}

/** Угол картинки так, чтобы её ширина/высота на холсте стали ratio. Центр сохраняется. */
export function placeWithAspect(place: CropPlace, nodeW: number, nodeH: number, ratio: number): CropPlace {
  const nw = Math.max(1, nodeW);
  const nh = Math.max(1, nodeH);
  const w = Math.max(MIN_PX, place.sw * nw);
  const newH = Math.max(MIN_PX, w / ratio);
  const cx = place.ox * nw + (place.sw * nw) / 2;
  const cy = place.oy * nh + (place.sh * nh) / 2;
  return { ...place, ox: (cx - w / 2) / nw, oy: (cy - newH / 2) / nh, sw: w / nw, sh: newH / nh };
}

function cornerLocal(corner: CropCorner, w: number, h: number) {
  return {
    x: (corner === "ne" || corner === "se" ? 1 : -1) * (w / 2),
    y: (corner === "sw" || corner === "se" ? 1 : -1) * (h / 2),
  };
}

/** Угол картинки в координатах узла. Поворот по часовой, y вниз. */
export function cropCorner(place: CropPlace, nodeW: number, nodeH: number, corner: CropCorner): { x: number; y: number } {
  const w = place.sw * nodeW;
  const h = place.sh * nodeH;
  const cx = place.ox * nodeW + w / 2;
  const cy = place.oy * nodeH + h / 2;
  const loc = cornerLocal(corner, w, h);
  const t = (place.rotation * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  return { x: cx + loc.x * cos - loc.y * sin, y: cy + loc.x * sin + loc.y * cos };
}

const OPPOSITE: Record<CropCorner, CropCorner> = { nw: "se", ne: "sw", sw: "ne", se: "nw" };

/**
 * Тянем угол. Противоположный угол остаётся на месте.
 * ratio — желаемая ширина/высота картинки на холсте; null — свободно.
 */
export function scaleCropCorner(
  place: CropPlace,
  nodeW: number,
  nodeH: number,
  corner: CropCorner,
  dx: number,
  dy: number,
  ratio: number | null,
): CropPlace {
  const fixed = cropCorner(place, nodeW, nodeH, OPPOSITE[corner]);
  const dragged = cropCorner(place, nodeW, nodeH, corner);
  const t = (place.rotation * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const ax = { x: cos, y: sin };
  const ay = { x: -sin, y: cos };
  const signX = corner === "ne" || corner === "se" ? 1 : -1;
  const signY = corner === "sw" || corner === "se" ? 1 : -1;
  const diag = { x: dragged.x + dx - fixed.x, y: dragged.y + dy - fixed.y };
  let w = (diag.x * ax.x + diag.y * ax.y) * signX;
  let h = (diag.x * ay.x + diag.y * ay.y) * signY;
  const w0 = place.sw * nodeW;
  const h0 = place.sh * nodeH;
  if (ratio && ratio > 0) {
    if (Math.abs(w - w0) >= Math.abs(h - h0) * ratio) h = w / ratio;
    else w = h * ratio;
  }
  w = Math.max(MIN_PX, w);
  h = Math.max(MIN_PX, h);
  const end = {
    x: fixed.x + signX * w * ax.x + signY * h * ay.x,
    y: fixed.y + signX * w * ax.y + signY * h * ay.y,
  };
  const cx = (fixed.x + end.x) / 2;
  const cy = (fixed.y + end.y) / 2;
  return {
    ox: (cx - w / 2) / nodeW,
    oy: (cy - h / 2) / nodeH,
    sw: w / nodeW,
    sh: h / nodeH,
    rotation: place.rotation,
  };
}
