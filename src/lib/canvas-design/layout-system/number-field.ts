/**
 * Числа инспектора: шаг scrub, выражения и один шаг undo на жест.
 * Shift важнее Alt. «10%» — доля текущего значения. Запятая — десятичная.
 */

export type ScrubUndo = {
  captureTimeout: number;
  stopCapturing: () => void;
};

let bound: ScrubUndo | null = null;

/** Редактор кладёт сюда UndoManager, чтобы поле само держало один шаг истории. */
export function bindScrubUndo(um: ScrubUndo | null) {
  bound = um;
}

export function boundScrubUndo() {
  return bound;
}

/**
 * Жест: следующая правка не склеивается с прошлой, а все транзакции жеста — один пункт,
 * даже если он длиннее обычных 400 мс. Конец отделяет следующий жест.
 */
export function openScrub(um: ScrubUndo | null): () => void {
  if (!um) return () => {};
  const prev = um.captureTimeout;
  um.stopCapturing();
  um.captureTimeout = 1e15;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    um.stopCapturing();
    um.captureTimeout = prev;
  };
}

export function round2(v: number) {
  return Math.round(v * 100) / 100;
}

export function fmtNum(v: number) {
  if (!Number.isFinite(v)) return "";
  return String(round2(v));
}

/** 1 за пиксель, Shift — 10, Alt — 0,1. Оба модификатора: шаг 10. */
export function scrubDelta(dx: number, shift: boolean, alt: boolean) {
  const step = shift ? 10 : alt ? 0.1 : 1;
  return dx * step;
}

export function clampNum(n: number, min?: number, max?: number) {
  let v = n;
  if (min != null) v = Math.max(min, v);
  if (max != null) v = Math.min(max, v);
  return round2(v);
}

/** Стрелка: ±1, с Shift ±10. */
export function arrowStep(down: boolean, shift: boolean) {
  const step = shift ? 10 : 1;
  return down ? -step : step;
}

const NUM = "-?\\d+(?:\\.\\d+)?";

/** «100+20», «50*2», «10%», обычное число. Мусор — null. */
export function evalExpr(raw: string, current: number): number | null {
  const s = raw.trim().replace(/\s+/g, "").replace(/,/g, ".");
  if (!s) return null;
  const pct = new RegExp(`^(${NUM})%$`).exec(s);
  if (pct) {
    const p = Number(pct[1]);
    return Number.isFinite(p) ? (current * p) / 100 : null;
  }
  const bin = new RegExp(`^(${NUM})([+\\-*/])(${NUM})$`).exec(s);
  if (bin) {
    const a = Number(bin[1]);
    const b = Number(bin[3]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (bin[2] === "+") return a + b;
    if (bin[2] === "-") return a - b;
    if (bin[2] === "*") return a * b;
    if (bin[2] === "/" && b !== 0) return a / b;
    return null;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Каждая база сдвигается на одну дельту и садится в min/max. */
export function scrubValues(bases: number[], dx: number, shift: boolean, alt: boolean, min?: number, max?: number) {
  const d = scrubDelta(dx, shift, alt);
  return bases.map((b) => clampNum(b + d, min, max));
}
