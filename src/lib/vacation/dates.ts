/** Даты графика — строки YYYY-MM-DD. Арифметика в UTC, чтобы не сдвигать день из-за пояса. */

export function parts(ymd: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

export function ymdFromParts(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function isYmd(value: string): boolean {
  return parts(value) !== null;
}

export function addDays(ymd: string, n: number): string {
  const p = parts(ymd);
  if (!p) throw new Error(`bad ymd ${ymd}`);
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return ymdFromParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonths(ymd: string, n: number): string {
  const p = parts(ymd);
  if (!p) throw new Error(`bad ymd ${ymd}`);
  const idx = p.m - 1 + n;
  const y = p.y + Math.floor(idx / 12);
  const m = ((idx % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return ymdFromParts(y, m + 1, Math.min(p.d, last));
}

export function addYears(ymd: string, n: number): string {
  return addMonths(ymd, n * 12);
}

export function daysInclusive(start: string, end: string): number {
  const a = parts(start);
  const b = parts(end);
  if (!a || !b) return 0;
  const da = Date.UTC(a.y, a.m - 1, a.d);
  const db = Date.UTC(b.y, b.m - 1, b.d);
  return Math.round((db - da) / 86400000) + 1;
}

export function eachDay(start: string, end: string): string[] {
  if (!isYmd(start) || !isYmd(end) || start > end) return [];
  const out: string[] = [];
  let d = start;
  let guard = 0;
  while (d <= end && guard < 800) {
    out.push(d);
    d = addDays(d, 1);
    guard++;
  }
  return out;
}

export function fmtRu(ymd: string): string {
  const p = parts(ymd);
  if (!p) return ymd;
  return `${String(p.d).padStart(2, "0")}.${String(p.m).padStart(2, "0")}.${p.y}`;
}

export const MONTH_IN = [
  "январе",
  "феврале",
  "марте",
  "апреле",
  "мае",
  "июне",
  "июле",
  "августе",
  "сентябре",
  "октябре",
  "ноябре",
  "декабре",
];

export const MONTH_NOM = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

export function monthKey(ymd: string): string {
  return ymd.slice(0, 7);
}

export function monthIn(ymd: string): string {
  const p = parts(ymd);
  return p ? MONTH_IN[p.m - 1] : ymd;
}

/** Ст. 123: не позднее 17 декабря года перед графиком. */
export function approvalDeadline(year: number): string {
  return `${year - 1}-12-17`;
}

export function yearStart(year: number): string {
  return `${year}-01-01`;
}

export function yearEnd(year: number): string {
  return `${year}-12-31`;
}

/** Хвост ленты: переход 25.12–07.01 и чуть дальше, до 31 января. */
export function scheduleEnd(year: number): string {
  return `${year + 1}-01-31`;
}

export function timelineDays(year: number): string[] {
  return eachDay(yearStart(year), scheduleEnd(year));
}
