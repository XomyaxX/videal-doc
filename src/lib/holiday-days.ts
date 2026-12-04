/**
 * Pure (client-safe) holiday lookup. Built-in list (ТК РФ ст.112, 2026) + server cache
 * filled from DB table Holiday by src/lib/holidays.ts.
 */
export type HolidayInfo = { ymd: string; title: string; kind: string; dayOff: boolean; greet: boolean };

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
