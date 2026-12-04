/** Клавиши пера, пока путь не завершён (волна 1 п.4, волна 2 P2-02/P2-03). */
import type { PenAnchor, PenDraft } from "./pen";

export type PenKey = { code: string; ctrl: boolean; meta: boolean; shift: boolean; alt: boolean };

/**
 * "undo-anchor" — Ctrl/Cmd+Z снимает последнюю точку черновика (а не откатывает прошлый объект).
 * "redo-anchor" — Ctrl+Shift+Z / Ctrl+Y возвращает снятую точку.
 * "swallow" — клавиша гасится: точки кончились, но черновик жив (есть снятые) — историю не трогаем;
 *   или повтор при черновике без снятых точек.
 * null — не наша клавиша: общая история и другие хоткеи (в т.ч. сразу после взвода пера, без точек и снятых).
 */
export function penDraftKey(opts: { mode: string | null; anchors: number; redo: number; key: PenKey }): "undo-anchor" | "redo-anchor" | "swallow" | null {
  const { mode, anchors, redo, key } = opts;
  if (mode !== "pen" || (anchors <= 0 && redo <= 0)) return null;
  if (!(key.ctrl || key.meta) || key.alt) return null;
  const isUndo = key.code === "KeyZ" && !key.shift;
  const isRedo = (key.code === "KeyZ" && key.shift) || (key.code === "KeyY" && !key.shift);
  if (isUndo) return anchors > 0 ? "undo-anchor" : "swallow";
  if (isRedo) return redo > 0 ? "redo-anchor" : "swallow";
  return null;
}

export type PenDraftStack = { draft: PenDraft; redo: readonly PenAnchor[] };

export function undoAnchor(s: PenDraftStack): { draft: PenDraft; redo: PenAnchor[] } {
  const last = s.draft.anchors[s.draft.anchors.length - 1];
  if (!last) return { draft: s.draft, redo: [...s.redo] };
  const anchors = s.draft.anchors.slice(0, -1);
  return { draft: { anchors, closed: s.draft.closed && anchors.length >= 3 }, redo: [...s.redo, last] };
}

export function redoAnchor(s: PenDraftStack): { draft: PenDraft; redo: PenAnchor[] } {
  const back = s.redo[s.redo.length - 1];
  if (!back) return { draft: s.draft, redo: [...s.redo] };
  return { draft: { anchors: [...s.draft.anchors, back], closed: false }, redo: s.redo.slice(0, -1) };
}

/** B1: описание элемента с фокусом (без DOM — для тестов). penControl — поле/ползунок панели стиля пера. */
export type FocusDesc = { tag: string; editable?: boolean; penControl?: boolean } | null;

const isTypingDesc = (t: FocusDesc) => Boolean(t && (t.tag === "INPUT" || t.tag === "TEXTAREA" || t.tag === "SELECT" || t.editable));

/** Клавиши, которыми управляется незавершённый путь: Ctrl/⌘+Z, Ctrl+Shift+Z, Ctrl/⌘+Y, Enter, Esc. */
export function isPenCommandKey(key: PenKey): boolean {
  if (key.code === "Enter" || key.code === "NumpadEnter" || key.code === "Escape") return !(key.ctrl || key.meta || key.alt);
  if (!(key.ctrl || key.meta) || key.alt) return false;
  return key.code === "KeyZ" || (key.code === "KeyY" && !key.shift);
}

/**
 * Куда идёт клавиша пера при данном фокусе:
 * "handle" — фокус не в поле ввода; "blur-and-handle" — фокус в поле/ползунке панели пера и это клавиша пера:
 * снять фокус (поле применит значение) и обработать; "ignore" — человек печатает в обычном поле, не перехватываем.
 */
export function penKeyFocusRoute(t: FocusDesc, key: PenKey): "handle" | "blur-and-handle" | "ignore" {
  if (!isTypingDesc(t)) return "handle";
  if (t?.penControl && isPenCommandKey(key)) return "blur-and-handle";
  return "ignore";
}

/** Клик по холсту в режиме рисования забирает фокус у поля ввода (иначе клавиши пера уходят в поле). */
export function shouldBlurOnCanvasDown(active: FocusDesc): boolean {
  return isTypingDesc(active);
}
