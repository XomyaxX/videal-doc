import { cloneBuffer, type ImageBuffer } from "./buffer";
import { adjustBuffer } from "./color";
import { cropBuffer, normRectToPixels } from "./crop";
import { applyCoverage, compositeMask, strokeCoverage } from "./mask";
import { flipBuffer, rotateBuffer } from "./orient";
import { selectionMask } from "./select";
import type { ImageOp } from "./types";
import { liquifyBuffer, perspectiveBuffer, scaleBuffer, skewBuffer, warpBuffer } from "./warp";

export type EditState = {
  image: ImageBuffer;
  origin: ImageBuffer;
  mask: Float32Array;
};

export function beginState(src: ImageBuffer): EditState {
  return { image: cloneBuffer(src), origin: cloneBuffer(src), mask: new Float32Array(src.width * src.height) };
}

function bakeGeom(st: EditState, fn: (img: ImageBuffer) => ImageBuffer) {
  const baked = compositeMask(st.image, st.mask);
  const next = fn(baked);
  st.image = next;
  st.origin = cloneBuffer(next);
  st.mask = new Float32Array(next.width * next.height);
}

function applyBrush(st: EditState, op: Extract<ImageOp, { kind: "brush" }>) {
  if (!op.points?.length) return;
  const cov = strokeCoverage(st.image.width, st.image.height, op);
  applyCoverage(st.image, st.origin, st.mask, op, cov);
}

function applySelection(st: EditState, op: Extract<ImageOp, { kind: "selection" }>) {
  const sel = selectionMask(st.image.width, st.image.height, op);
  const color = op.color ?? { r: 0, g: 0, b: 0, a: 1 };
  for (let i = 0; i < sel.length; i++) {
    if (!sel[i]) continue;
    if (op.action === "delete") {
      st.mask[i] = 1;
    } else {
      const di = i * 4;
      st.image.data[di] = color.r;
      st.image.data[di + 1] = color.g;
      st.image.data[di + 2] = color.b;
      st.image.data[di + 3] = Math.round(Math.min(1, Math.max(0, color.a)) * 255);
      st.mask[i] = 0;
    }
  }
}

export function applyOne(st: EditState, op: ImageOp) {
  switch (op.kind) {
    case "brush":
      applyBrush(st, op);
      return;
    case "selection":
      applySelection(st, op);
      return;
    case "adjust":
      st.image = adjustBuffer(st.image, op);
      st.origin = cloneBuffer(st.image);
      return;
    case "flip":
      bakeGeom(st, (img) => flipBuffer(img, op.axis));
      return;
    case "rotate":
      bakeGeom(st, (img) => rotateBuffer(img, op.degrees));
      return;
    case "crop":
      bakeGeom(st, (img) => {
        const px = normRectToPixels(img.width, img.height, op);
        return cropBuffer(img, px, op.rotation || 0);
      });
      return;
    case "scale":
      bakeGeom(st, (img) => scaleBuffer(img, op.sx, op.sy));
      return;
    case "skew":
      bakeGeom(st, (img) => skewBuffer(img, op.kx, op.ky));
      return;
    case "perspective":
      bakeGeom(st, (img) => perspectiveBuffer(img, op.corners));
      return;
    case "warp":
      bakeGeom(st, (img) => warpBuffer(img, op.points, op.cols, op.rows));
      return;
    case "liquify":
      bakeGeom(st, (img) => liquifyBuffer(img, op));
      return;
    default:
      return;
  }
}

/** Повтор стека. Исходный буфер не меняется. */
export function replay(src: ImageBuffer, ops: ImageOp[]): EditState {
  const st = beginState(src);
  for (const op of ops) applyOne(st, op);
  return st;
}

export function applyOps(src: ImageBuffer, ops: ImageOp[]): ImageBuffer {
  const st = replay(src, ops);
  return compositeMask(st.image, st.mask);
}
