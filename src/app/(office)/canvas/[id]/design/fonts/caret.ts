"use client";

export type TextCaret = { id: string; start: number; end: number };

let caret: TextCaret | null = null;
let version = 0;
const listeners = new Set<() => void>();

export function setTextCaret(next: TextCaret | null) {
  if (caret?.id === next?.id && caret?.start === next?.start && caret?.end === next?.end) return;
  caret = next;
  version += 1;
  for (const cb of listeners) cb();
}

export function getTextCaret() {
  return caret;
}

export function subscribeTextCaret(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function textCaretVersion() {
  return version;
}
