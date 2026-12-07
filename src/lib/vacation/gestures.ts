import { addDays, daysInclusive, isYmd } from "./dates";
import type { PeriodDraft } from "./types";

export type Gesture =
  | { kind: "move"; deltaDays: number }
  | { kind: "resize"; edge: "start" | "end"; deltaDays: number }
  | { kind: "split"; atYmd: string }
  | { kind: "merge"; otherId: string }
  | { kind: "delete" };

export function shiftYmd(ymd: string, delta: number): string {
  return addDays(ymd, delta);
}

export function movedPeriod(period: PeriodDraft, deltaDays: number): PeriodDraft {
  return { ...period, startYmd: addDays(period.startYmd, deltaDays), endYmd: addDays(period.endYmd, deltaDays), source: period.source === "proposed" ? "manual" : period.source || "manual" };
}

export function resizedPeriod(period: PeriodDraft, edge: "start" | "end", deltaDays: number): PeriodDraft {
  let startYmd = period.startYmd;
  let endYmd = period.endYmd;
  if (edge === "start") startYmd = addDays(startYmd, deltaDays);
  else endYmd = addDays(endYmd, deltaDays);
  if (startYmd > endYmd) {
    if (edge === "start") startYmd = endYmd;
    else endYmd = startYmd;
  }
  return { ...period, startYmd, endYmd, source: "manual" };
}

export function splitPeriod(period: PeriodDraft, atYmd: string): [PeriodDraft, PeriodDraft] | null {
  if (!isYmd(atYmd) || atYmd <= period.startYmd || atYmd > period.endYmd) return null;
  const leftEnd = addDays(atYmd, -1);
  if (leftEnd < period.startYmd) return null;
  const left: PeriodDraft = { ...period, id: period.id ? `${period.id}-a` : undefined, endYmd: leftEnd, source: "manual" };
  const right: PeriodDraft = { ...period, id: period.id ? `${period.id}-b` : undefined, startYmd: atYmd, source: "manual", agreedEarly: period.agreedEarly };
  if (daysInclusive(left.startYmd, left.endYmd) < 1 || daysInclusive(right.startYmd, right.endYmd) < 1) return null;
  return [left, right];
}

export function periodsTouch(a: PeriodDraft, b: PeriodDraft): boolean {
  if (a.userId !== b.userId) return false;
  const left = a.startYmd <= b.startYmd ? a : b;
  const right = left === a ? b : a;
  return right.startYmd <= addDays(left.endYmd, 1);
}

export function mergeTwo(a: PeriodDraft, b: PeriodDraft): PeriodDraft | null {
  if (!periodsTouch(a, b)) return null;
  return {
    id: a.id || b.id,
    userId: a.userId,
    startYmd: a.startYmd < b.startYmd ? a.startYmd : b.startYmd,
    endYmd: a.endYmd > b.endYmd ? a.endYmd : b.endYmd,
    agreedEarly: Boolean(a.agreedEarly || b.agreedEarly),
    source: "manual",
  };
}

export function applyGesture(periods: PeriodDraft[], periodId: string, gesture: Gesture): { periods: PeriodDraft[]; error?: string } {
  const current = periods.find((p) => p.id === periodId);
  if (!current) return { periods, error: "часть не найдена" };
  if (gesture.kind === "delete") return { periods: periods.filter((p) => p.id !== periodId) };
  if (gesture.kind === "move") {
    const next = movedPeriod(current, gesture.deltaDays);
    return { periods: collapseOwn(periods.map((p) => (p.id === periodId ? next : p)), next.userId) };
  }
  if (gesture.kind === "resize") {
    const next = resizedPeriod(current, gesture.edge, gesture.deltaDays);
    return { periods: collapseOwn(periods.map((p) => (p.id === periodId ? next : p)), next.userId) };
  }
  if (gesture.kind === "split") {
    const parts = splitPeriod(current, gesture.atYmd);
    if (!parts) return { periods, error: "здесь нечего резать" };
    return { periods: periods.flatMap((p) => (p.id === periodId ? parts : [p])) };
  }
  const other = periods.find((p) => p.id === gesture.otherId && p.userId === current.userId);
  if (!other) return { periods, error: "не с чем склеить" };
  const merged = mergeTwo(current, other);
  if (!merged) return { periods, error: "части не соприкасаются" };
  return { periods: periods.filter((p) => p.id !== other.id).map((p) => (p.id === periodId ? merged : p)) };
}

/** Добавить часть на ленту (в том числе на пустую строку) и склеить соседние. */
export function addPeriodToUser(periods: PeriodDraft[], draft: PeriodDraft): PeriodDraft[] {
  const startYmd = draft.startYmd <= draft.endYmd ? draft.startYmd : draft.endYmd;
  const endYmd = draft.startYmd <= draft.endYmd ? draft.endYmd : draft.startYmd;
  const added: PeriodDraft = {
    ...draft,
    startYmd,
    endYmd,
    id: draft.id || `new-${draft.userId}-${startYmd}-${endYmd}`,
    source: draft.source || "manual",
    agreedEarly: Boolean(draft.agreedEarly),
  };
  return collapseOwn([...periods, added], added.userId);
}

function collapseOwn(periods: PeriodDraft[], userId: string): PeriodDraft[] {
  const mine = periods.filter((p) => p.userId === userId).sort((a, b) => a.startYmd.localeCompare(b.startYmd));
  const rest = periods.filter((p) => p.userId !== userId);
  const folded: PeriodDraft[] = [];
  for (const p of mine) {
    const prev = folded[folded.length - 1];
    if (prev && periodsTouch(prev, p)) {
      const merged = mergeTwo(prev, p);
      if (merged) {
        folded[folded.length - 1] = { ...merged, id: prev.id };
        continue;
      }
    }
    folded.push(p);
  }
  return [...rest, ...folded];
}

/** Сдвиг мыши в пикселях → целые дни: округление к ближайшему дню (ширина дня может быть дробной). */
export function snapDays(dx: number, dayWidth: number): number {
  if (!(dayWidth > 0)) return 0;
  const n = Math.round(dx / dayWidth);
  return n === 0 ? 0 : n;
}

/** Масштаб ленты: весь год, квартал или месяц на ширину экрана. */
export type GanttScale = "year" | "quarter" | "month";

export const SCALE_LABEL: Record<GanttScale, string> = { year: "Год", quarter: "Квартал", month: "Месяц" };

/** Сколько дней должно поместиться в ширину при масштабе: год — вся лента, квартал — 92, месяц — 31. */
export function visibleDays(scale: GanttScale, totalDays: number): number {
  if (totalDays <= 0) return 0;
  if (scale === "quarter") return Math.min(totalDays, 92);
  if (scale === "month") return Math.min(totalDays, 31);
  return totalDays;
}

/**
 * Ширина дня из ширины контейнера (ResizeObserver): доступные пиксели / видимые дни, дробная.
 * 1 px запаса, чтобы сумма дробных ширин не дала горизонтальной прокрутки. Нет замера — fallback.
 */
export function dayWidthFor(availPx: number, totalDays: number, scale: GanttScale, fallback: number): number {
  const visible = visibleDays(scale, totalDays);
  if (!(availPx > 1) || visible <= 0) return fallback;
  return (availPx - 1) / visible;
}

/** Номер дня ленты → левый край в пикселях. */
export function dayToPx(index: number, dayWidth: number): number {
  return index * dayWidth;
}

/** Пиксель от начала ленты → номер дня (день, в который попал курсор), в пределах ленты. */
export function pxToDay(x: number, dayWidth: number, totalDays: number): number {
  if (!(dayWidth > 0) || totalDays <= 0) return 0;
  const i = Math.floor(x / dayWidth + 1e-9);
  return Math.min(Math.max(i, 0), totalDays - 1);
}

/** Полоска с дня start по день end включительно: левый край и ширина в пикселях. */
export function spanPx(startIndex: number, endIndex: number, dayWidth: number): { left: number; width: number } {
  return { left: dayToPx(startIndex, dayWidth), width: (endIndex - startIndex + 1) * dayWidth };
}

export function midpoint(period: PeriodDraft): string {
  const n = daysInclusive(period.startYmd, period.endYmd);
  return addDays(period.startYmd, Math.floor(n / 2));
}
