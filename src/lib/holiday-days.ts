/**
 * Pure (client-safe) holiday lookup. Built-in list (ТК РФ ст.112, 2026) + server cache
 * filled from DB table Holiday by src/lib/holidays.ts.
 */
export type HolidayInfo = {
  ymd: string;
  title: string;
  kind: string;
  dayOff: boolean;
  greet: boolean;
  /** Сокращение рабочего дня в минутах (ТК РФ ст. 95). Нет поля / 0 — полный день. */
  shortMinutes?: number;
};

const BUILTIN: HolidayInfo[] = [
  ...["01", "02", "03", "04", "05", "06", "08"].map((d) => ({
    ymd: `2026-01-${d}`,
    title: "Новогодние каникулы",
    kind: "federal",
    dayOff: true,
    greet: d === "01",
  })),
  { ymd: "2026-01-07", title: "Рождество Христово", kind: "federal", dayOff: true, greet: true },
  { ymd: "2026-02-23", title: "День защитника Отечества", kind: "federal", dayOff: true, greet: true },
  { ymd: "2026-03-08", title: "Международный женский день", kind: "federal", dayOff: true, greet: true },
  { ymd: "2026-05-01", title: "Праздник Весны и Труда", kind: "federal", dayOff: true, greet: true },
  { ymd: "2026-05-09", title: "День Победы", kind: "federal", dayOff: true, greet: true },
  { ymd: "2026-06-12", title: "День России", kind: "federal", dayOff: true, greet: true },
  { ymd: "2026-11-04", title: "День народного единства", kind: "federal", dayOff: true, greet: true },
];

export const BUILTIN_HOLIDAYS = BUILTIN;

let cache: Map<string, HolidayInfo> = new Map(BUILTIN.map((h) => [h.ymd, h]));

/** Server: replace cache with DB rows (DB wins over built-in for the same ymd; deleted rows drop it). */
export function setHolidayCache(rows: HolidayInfo[], deletedYmds: string[] = []) {
  const next = new Map(BUILTIN.map((h) => [h.ymd, h]));
  for (const y of deletedYmds) next.delete(y);
  for (const r of rows) next.set(r.ymd, r);
  cache = next;
}

export function holidayOn(ymd: string): HolidayInfo | null {
  return cache.get(ymd) || null;
}

export function holidaysBetween(from: string, to: string): HolidayInfo[] {
  return [...cache.values()].filter((h) => h.ymd >= from && h.ymd <= to).sort((a, b) => a.ymd.localeCompare(b.ymd));
}

function isoDow(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

/** Office workday: workday_override → true; dayOff holiday → false; else Mon–Fri. */
export function isOfficeWorkday(ymd: string) {
  const h = cache.get(ymd);
  if (h && h.kind === "workday_override" && !h.dayOff) return true;
  if (h && h.dayOff) return false;
  return isoDow(ymd) <= 5;
}

/** Полный рабочий день офиса, минуты (8 ч при 40-часовой неделе). */
export const OFFICE_DAY_MINUTES = 8 * 60;
/** Конец рабочего дня офиса, минуты от полуночи (18:00). */
export const OFFICE_DAY_END = 18 * 60;
/** Потолок сокращения дня (защита от опечаток в справочнике). */
export const MAX_SHORT_MINUTES = 120;

/**
 * Сокращение рабочего дня (предпраздничный день, ТК РФ ст. 95), минуты.
 * Только для рабочего дня офиса: в выходной / праздник — 0. Без данных — 0 (старое поведение).
 * Рабочая суббота может быть одновременно сокращённой: kind=workday_override + shortMinutes.
 */
export function officeShortMinutes(ymd: string) {
  if (!isOfficeWorkday(ymd)) return 0;
  const m = Math.round(Number(cache.get(ymd)?.shortMinutes ?? 0));
  return Number.isFinite(m) && m > 0 ? Math.min(m, MAX_SHORT_MINUTES) : 0;
}

/** Норма рабочего дня офиса в минутах: 0 в нерабочий день, 480 − сокращение в рабочий. */
export function officeWorkMinutes(ymd: string) {
  return isOfficeWorkday(ymd) ? OFFICE_DAY_MINUTES - officeShortMinutes(ymd) : 0;
}

/** Конец рабочего дня с учётом сокращения (18:00 → 17:00 в предпраздничный день). */
export function officeDayEndMinutes(ymd: string) {
  return OFFICE_DAY_END - officeShortMinutes(ymd);
}

/** Порог «ушёл раньше»: базовый порог (17:45) минус сокращение дня (→ 16:45). */
export function earlyOutCutoff(ymd: string, base: number) {
  return base - officeShortMinutes(ymd);
}

/** Норма месяца «YYYY-MM» (40-часовая пятидневка): рабочие дни, минуты, сокращённые дни. */
export function officeMonthNorm(month: string) {
  const [y, m] = month.split("-").map(Number);
  const out = { workdays: 0, minutes: 0, shortDays: [] as string[] };
  if (!y || !m) return out;
  for (let d = 1; d <= 31; d++) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) break;
    const ymd = dt.toISOString().slice(0, 10);
    if (!isOfficeWorkday(ymd)) continue;
    out.workdays += 1;
    out.minutes += officeWorkMinutes(ymd);
    if (officeShortMinutes(ymd) > 0) out.shortDays.push(ymd);
  }
  return out;
}
