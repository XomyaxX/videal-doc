/**
 * Линейки редактора: шаг делений под масштаб и полоска выделения на линейке.
 * Координаты экрана: screen = world * scale + offset (offset — view.x или view.y).
 */

export const RULER_PX = 20;

export type RulerTick = {
  screen: number;
  world: number;
  major: boolean;
  label: string | null;
};

export type RulerSpan = { x: number; w: number };

/** Крупный шаг в мировых единицах, чтобы между подписями было около 72 экранных пикселей. */
export function rulerStep(scale: number): { major: number; parts: number } {
  const safe = scale > 1e-6 ? scale : 1e-6;
  const raw = 72 / safe;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  const major = (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * pow;
  return { major, parts: 5 };
}

export function formatTick(world: number): string {
  const r = Math.round(world * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
}

/** Деления от insetPx до lengthPx. Мелкий шаг — major/5. */
export function rulerTicks(offsetPx: number, scale: number, lengthPx: number, insetPx = RULER_PX): RulerTick[] {
  if (!(scale > 0) || !(lengthPx > insetPx)) return [];
  const { major, parts } = rulerStep(scale);
  const minor = major / parts;
  const worldAt = (screen: number) => (screen - offsetPx) / scale;
  const lo = Math.min(worldAt(insetPx), worldAt(lengthPx));
  const hi = Math.max(worldAt(insetPx), worldAt(lengthPx));
  let i0 = Math.floor(lo / minor);
  let i1 = Math.ceil(hi / minor);
  if (i1 - i0 > 600) {
    const mid = Math.round(((lo + hi) / 2) / minor);
    i0 = mid - 300;
    i1 = mid + 300;
  }
  const out: RulerTick[] = [];
  for (let i = i0; i <= i1; i++) {
    const world = (i * major) / parts;
    const screen = world * scale + offsetPx;
    if (screen < insetPx - 0.5 || screen > lengthPx + 0.5) continue;
    const majorTick = i % parts === 0;
    out.push({ screen, world, major: majorTick, label: majorTick ? formatTick(world) : null });
  }
  return out;
}

/**
 * Отрезок выделения на линейке в экранных пикселях.
 * a и b — края в мире (порядок любой). Обрезается линейкой; целиком за кадром — null.
 */
export function rulerHighlight(a: number, b: number, offsetPx: number, scale: number, lengthPx: number, insetPx = RULER_PX): RulerSpan | null {
  if (!(scale > 0)) return null;
  const s0 = a * scale + offsetPx;
  const s1 = b * scale + offsetPx;
  const lo = Math.max(insetPx, Math.min(s0, s1));
  const hi = Math.min(lengthPx, Math.max(s0, s1));
  if (hi - lo < 0.5) return null;
  return { x: lo, w: hi - lo };
}
