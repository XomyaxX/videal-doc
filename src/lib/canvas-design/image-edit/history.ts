import { opsEqual, type ImageOp } from "./types";

/** Стек undo внутри режима. Снимок — список операций, не пиксели документа. */
export type History<T> = { past: T[]; present: T; future: T[] };

const LIMIT = 80;

export function historyStart<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export function historyPush<T>(h: History<T>, next: T, equal?: (a: T, b: T) => boolean): History<T> {
  if (equal ? equal(h.present, next) : Object.is(h.present, next)) return h;
  const past = h.past.length >= LIMIT ? [...h.past.slice(-(LIMIT - 1)), h.present] : [...h.past, h.present];
  return { past, present: next, future: [] };
}

export function historyUndo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  const present = h.past[h.past.length - 1];
  return { past: h.past.slice(0, -1), present, future: [h.present, ...h.future] };
}

export function historyRedo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  const present = h.future[0];
  return { past: [...h.past, h.present], present, future: h.future.slice(1) };
}

export function historyCanUndo(h: History<unknown>): boolean {
  return h.past.length > 0;
}

export function historyCanRedo(h: History<unknown>): boolean {
  return h.future.length > 0;
}

/** Каждая операция — отдельный шаг, чтобы повторное открытие можно было откатывать. */
export function historyFromOps(ops: ImageOp[]): History<ImageOp[]> {
  let h = historyStart<ImageOp[]>([]);
  for (let i = 0; i < ops.length; i++) h = historyPush(h, ops.slice(0, i + 1), opsEqual);
  return h;
}
