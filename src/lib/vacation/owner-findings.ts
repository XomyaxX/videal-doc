import { monthIn, monthKey } from "./dates";
import { OWNER_SCHEDULE_2027 } from "./fixture";
import { parseScheduleText } from "./parse";
import { measurePeriod, rightStartsOn, vacationDaysOf } from "./rules";
import type { HolidayMark, PeriodDraft } from "./types";

export type OwnerPersonFinding = {
  name: string;
  hireYmd: string | null;
  rightYmd: string | null;
  calendarSum: number;
  vacationSum: number;
  holidayDays: number;
  has14: boolean;
  early: boolean;
  parts: { raw: string; startYmd: string; endYmd: string; calendarDays: number; vacationDays: number; hintDays: number | null }[];
};

export function ownerPeople(year: number, holidays: HolidayMark[] = []): OwnerPersonFinding[] {
  return parseScheduleText(OWNER_SCHEDULE_2027, year).map((row) => {
    const periods: PeriodDraft[] = row.periods.map((p) => ({ userId: row.rawName, startYmd: p.startYmd, endYmd: p.endYmd }));
    const measured = vacationDaysOf(periods, row.rawName, holidays);
    const parts = row.periods.map((p) => {
      const m = measurePeriod(p.startYmd, p.endYmd, holidays);
      return { raw: p.raw, startYmd: p.startYmd, endYmd: p.endYmd, calendarDays: m.calendarDays, vacationDays: m.vacationDays, hintDays: p.hintDays };
    });
    const rightYmd = row.hireYmd ? rightStartsOn(row.hireYmd) : null;
    return {
      name: row.rawName,
      hireYmd: row.hireYmd,
      rightYmd,
      calendarSum: parts.reduce((s, p) => s + p.calendarDays, 0),
      vacationSum: measured.vacationDays,
      holidayDays: measured.holidayDays,
      has14: parts.some((p) => p.vacationDays >= 14),
      early: Boolean(rightYmd && periods.some((p) => p.startYmd < rightYmd)),
      parts,
    };
  });
}

export function monthStartOverflow(year: number, limit = 2): { month: string; label: string; names: string[] }[] {
  const people = ownerPeople(year);
  const buckets = new Map<string, string[]>();
  for (const person of people) {
    const seen = new Set<string>();
    for (const part of person.parts) {
      const key = monthKey(part.startYmd);
      if (seen.has(key)) continue;
      seen.add(key);
      const list = buckets.get(key) || [];
      list.push(person.name);
      buckets.set(key, list);
    }
  }
  return [...buckets.entries()]
    .filter(([, names]) => names.length > limit)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, names]) => ({ month: key, label: monthIn(`${key}-01`), names }));
}

export function simultaneousPeaks(year: number, holidays: HolidayMark[] = []): { ymd: string; names: string[] }[] {
  const people = ownerPeople(year, holidays);
  const days = new Map<string, string[]>();
  for (const person of people) {
    for (const part of person.parts) {
      let d = part.startYmd;
      while (d <= part.endYmd) {
        const list = days.get(d) || [];
        if (!list.includes(person.name)) list.push(person.name);
        days.set(d, list);
        const [y, m, day] = d.split("-").map(Number);
        const next = new Date(Date.UTC(y, m - 1, day + 1));
        d = next.toISOString().slice(0, 10);
      }
    }
  }
  return [...days.entries()]
    .filter(([, names]) => names.length > 2)
    .map(([ymd, names]) => ({ ymd, names }))
    .sort((a, b) => a.ymd.localeCompare(b.ymd) || b.names.length - a.names.length);
}
