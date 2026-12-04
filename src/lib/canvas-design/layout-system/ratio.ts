/**
 * Связь пропорций W/H. Поле lockRatio необязательное: нет поля — пропорции свободны.
 * Нулевая сторона не даёт деления: меняется только та ось, которую правят.
 */
function round2(v: number) {
  return Math.round(v * 100) / 100;
}

export function sizeWithLock(
  w: number,
  h: number,
  axis: "w" | "h",
  next: number,
  locked: boolean,
): { w?: number; h?: number } {
  const v = round2(Math.max(0, Number(next)));
  if (!Number.isFinite(v)) return {};
  if (!locked) return axis === "w" ? { w: v } : { h: v };
  if (axis === "w") {
    if (!(w > 0)) return { w: v };
    return { w: v, h: round2(Math.max(0, v * (h / w))) };
  }
  if (!(h > 0)) return { h: v };
  return { h: v, w: round2(Math.max(0, v * (w / h))) };
}
