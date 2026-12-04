import { adjustIsZero, type ImageOp } from "./types";

/** Черновики ползунков (коррекция, масштаб, наклон): шаг записывается отпусканием ползунка. */
export function isSliderDraft(op: ImageOp | null | undefined): op is Extract<ImageOp, { kind: "adjust" | "scale" | "skew" }> {
  return !!op && (op.kind === "adjust" || op.kind === "scale" || op.kind === "skew");
}

export function sliderDraftIsNoop(op: Extract<ImageOp, { kind: "adjust" | "scale" | "skew" }>): boolean {
  if (op.kind === "adjust") return adjustIsZero(op);
  if (op.kind === "scale") return op.sx === 1 && op.sy === 1;
  return op.kx === 0 && op.ky === 0;
}

/**
 * QA T-KA1B P1-5: коррекция без «отпускания» (клавиатура, ввод значения, переход к «Обрезке») оставалась
 * черновиком, и следующий шаг (обрезка, поворот) её затирал. Незаписанный черновик ползунка сначала
 * становится шагом, потом добавляется новый.
 */
export function opsWithPending(present: ImageOp[], draft: ImageOp | null | undefined, op: ImageOp | null): ImageOp[] {
  const out = [...present];
  if (isSliderDraft(draft) && draft !== op && !sliderDraftIsNoop(draft)) out.push(draft);
  if (op) out.push(op);
  return out;
}

/** QA P2-16: диаметр кисти в px файла. Радиус = size% меньшей стороны кадра (как в mask.ts). */
export function brushPx(sizePct: number, w: number, h: number) {
  return Math.max(1, Math.round(2 * (sizePct / 100) * Math.min(w, h)));
}
