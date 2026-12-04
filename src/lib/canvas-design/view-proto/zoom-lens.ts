/**
 * Волна 5, п.45: лупа Z в дизайне (как в Figma). Пока зажата Z: клик приближает, Alt+клик отдаляет,
 * рамка — зум в рамку. Чистая математика и разбор клавиш; оверлей — ZoomLens.tsx в ViewProtoBridge,
 * DesignHost не меняется (инструмент редактора остаётся прежним, лупа — временный слой поверх сцены).
 */
import { clampZoom } from "./zoom-menu";

export type LensView = { x: number; y: number; scale: number };
export type LensPoint = { x: number; y: number };
export type LensRect = { x: number; y: number; w: number; h: number };

/** За один клик — вдвое (Figma берёт ступени; для предсказуемости — ×2 / ×0,5). */
export const LENS_STEP = 2;
/** Короче этого в экранных пикселях — клик, а не рамка. */
export const LENS_DRAG_PX = 4;
/** Поле вокруг рамки при зуме в рамку, экранные пиксели. */
export const LENS_PAD = 24;

/** Z без Ctrl/Cmd/Shift. Alt допустим (Z+Alt в любом порядке). */
export function isLensKey(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "shiftKey">): boolean {
  return e.code === "KeyZ" && !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

/** Ввод текста: поля, редактирование текста на сцене, выпадающие списки. Лупа там не включается. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean; closest?: (s: string) => unknown } | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable) return true;
  return Boolean(el.closest?.('[contenteditable="true"], [role="textbox"], [role="combobox"]'));
}

/** Масштаб ×factor вокруг точки p (экранные координаты): точка под курсором остаётся на месте. */
export function lensZoomAt(v: LensView, p: LensPoint, factor: number): LensView {
  const scale = clampZoom(v.scale * factor);
  const wx = (p.x - v.x) / v.scale;
  const wy = (p.y - v.y) / v.scale;
  return { scale, x: p.x - wx * scale, y: p.y - wy * scale };
}

/** Клик: приблизить или (с Alt) отдалить. */
export function lensClick(v: LensView, p: LensPoint, out: boolean): LensView {
  return lensZoomAt(v, p, out ? 1 / LENS_STEP : LENS_STEP);
}

/** Рамка (экранные координаты) → вид, в котором рамка вписана в область size с полем LENS_PAD и стоит по центру. */
export function lensFitRect(v: LensView, rect: LensRect, size: { w: number; h: number }): LensView {
  const w = Math.max(1, rect.w) / v.scale;
  const h = Math.max(1, rect.h) / v.scale;
  const cx = (rect.x + rect.w / 2 - v.x) / v.scale;
  const cy = (rect.y + rect.h / 2 - v.y) / v.scale;
  const fit = Math.min(Math.max(1, size.w - LENS_PAD * 2) / w, Math.max(1, size.h - LENS_PAD * 2) / h);
  const scale = clampZoom(fit);
  return { scale, x: size.w / 2 - cx * scale, y: size.h / 2 - cy * scale };
}

export function rectFrom(a: LensPoint, b: LensPoint): LensRect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

export type LensGesture = { kind: "click" | "rect"; rect: LensRect };

/** Итог жеста по точке нажатия и отпускания. */
export function lensGesture(down: LensPoint, up: LensPoint): LensGesture {
  const rect = rectFrom(down, up);
  return { kind: Math.max(rect.w, rect.h) < LENS_DRAG_PX ? "click" : "rect", rect };
}

/** Применить жест к виду. Alt с рамкой не отдаляет — рамка всегда приближает (как в Figma). */
export function lensApply(v: LensView, g: LensGesture, down: LensPoint, out: boolean, size: { w: number; h: number }): LensView {
  return g.kind === "rect" ? lensFitRect(v, g.rect, size) : lensClick(v, down, out);
}
