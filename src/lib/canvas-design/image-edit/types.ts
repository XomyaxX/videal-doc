/** Операции редактора картинки. Все координаты — доли кадра 0..1, радиусы — доля меньшей стороны. JSON без бинарных полей. */

export type Pt = { x: number; y: number };
export type Rgba = { r: number; g: number; b: number; a: number };
export type Aspect = "free" | "1:1" | "4:3" | "16:9" | "source";

export type BrushOp = {
  kind: "brush";
  mode: "paint" | "erase" | "restore";
  /** Радиус = size * min(ширина, высота) текущего кадра. */
  size: number;
  /** 0 — мягко, 1 — жёстко. */
  hardness: number;
  /** 0..1 */
  opacity: number;
  color?: Rgba;
  points: Pt[];
};

export type SelectionOp = {
  kind: "selection";
  shape: "rect" | "lasso";
  rect?: { x: number; y: number; w: number; h: number };
  points?: Pt[];
  action: "delete" | "fill";
  color?: Rgba;
  invert: boolean;
};

export type AdjustOp = {
  kind: "adjust";
  /** -100..100, прибавка к каналу = round(v * 255 / 100). */
  brightness: number;
  /** -100..100, коэффициент (100+v)/100 вокруг 128. */
  contrast: number;
  /** -100..100,  -100 = яркость Rec.709, 0 = как было. */
  saturation: number;
  /** -100..100, ступени = v/50 (50 → ×2). */
  exposure: number;
  /** -100..100, тёплый плюс: R += v, B -= v. */
  temperature: number;
  /** Градусы, поворот тона. */
  hue: number;
  /** 0..100, нерезкая маска. */
  sharpness: number;
  /** 0..100, радиус = (v/100) * min(w, h). */
  blur: number;
};

export type FlipOp = { kind: "flip"; axis: "x" | "y" };
export type RotateOp = { kind: "rotate"; degrees: number };
export type CropOp = {
  kind: "crop";
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  aspect: Aspect;
};
export type ScaleOp = { kind: "scale"; sx: number; sy: number };
export type SkewOp = { kind: "skew"; kx: number; ky: number };
/** Углы tl, tr, br, bl — куда переезжают углы кадра, в долях. */
export type PerspectiveOp = { kind: "perspective"; corners: [Pt, Pt, Pt, Pt] };
/** Вершины сетки: откуда брать пиксель для регулярной выходной сетки. */
export type WarpOp = { kind: "warp"; cols: 3 | 4; rows: 3 | 4; points: Pt[] };
export type LiquifyOp = {
  kind: "liquify";
  mode: "shift" | "bloat" | "pinch";
  size: number;
  /** -1..1. Сдвиг измеряется в радиусах кисти. */
  amount: number;
  points: Pt[];
};

export type ImageOp =
  | BrushOp
  | SelectionOp
  | AdjustOp
  | FlipOp
  | RotateOp
  | CropOp
  | ScaleOp
  | SkewOp
  | PerspectiveOp
  | WarpOp
  | LiquifyOp;

export type MaskRle = { width: number; height: number; runs: number[] };

/** Необязательное поле узла. Исходный ассет — baseAssetId, на холсте виден resultAssetId. */
export type ImageEdit = {
  baseAssetId: string;
  ops: ImageOp[];
  resultAssetId?: string;
  mask?: MaskRle;
};

const KINDS = new Set([
  "brush",
  "selection",
  "adjust",
  "flip",
  "rotate",
  "crop",
  "scale",
  "skew",
  "perspective",
  "warp",
  "liquify",
]);

export function isImageOp(v: unknown): v is ImageOp {
  if (!v || typeof v !== "object") return false;
  const k = (v as { kind?: unknown }).kind;
  return typeof k === "string" && KINDS.has(k);
}

export function opsEqual(a: ImageOp[], b: ImageOp[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export const ADJUST_ZERO: AdjustOp = {
  kind: "adjust",
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  temperature: 0,
  hue: 0,
  sharpness: 0,
  blur: 0,
};

export function adjustIsZero(op: AdjustOp): boolean {
  return (
    op.brightness === 0 &&
    op.contrast === 0 &&
    op.saturation === 0 &&
    op.exposure === 0 &&
    op.temperature === 0 &&
    op.hue === 0 &&
    op.sharpness === 0 &&
    op.blur === 0
  );
}
