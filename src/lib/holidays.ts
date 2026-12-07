import { prisma } from "./prisma";
import { setHolidayCache, holidayOn, isOfficeWorkday, holidaysBetween } from "./holiday-days";

export { holidayOn, isOfficeWorkday, holidaysBetween };

let loadedAt = 0;

/** Refresh in-memory holiday cache from DB (5 min TTL). Safe if table is missing. */
export async function refreshHolidays(force = false) {
  if (!force && Date.now() - loadedAt < 5 * 60 * 1000) return;
  try {
    const rows = await prisma.holiday.findMany();
    setHolidayCache(
      rows.filter((r) => !r.deletedAt).map((r) => ({ ymd: r.ymd, title: r.title, kind: r.kind, dayOff: r.dayOff, greet: r.greet, shortMinutes: r.shortMinutes })),
      rows.filter((r) => r.deletedAt).map((r) => r.ymd),
    );
    loadedAt = Date.now();
  } catch (e) {
    console.error("holidays", e instanceof Error ? e.message : e);
  }
}
