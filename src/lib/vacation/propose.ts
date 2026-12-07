import { addDays, yearEnd, yearStart } from "./dates";
import { endForVacationDays, measurePeriod, rightStartsOn, vacationDaysOf } from "./rules";
import type { BlackoutDraft, ConcurrencyMode, HolidayMark, PeriodDraft, PersonCtx } from "./types";

export type ProposeNote = { userId: string; text: string };

export function proposeSchedule(input: {
  year: number;
  people: PersonCtx[];
  holidays: HolidayMark[];
  blackouts: BlackoutDraft[];
  existing: PeriodDraft[];
  limit: number;
  mode: ConcurrencyMode;
}): { periods: PeriodDraft[]; notes: ProposeNote[] } {
  const notes: ProposeNote[] = [];
  const placed: PeriodDraft[] = input.existing.map((p) => ({ ...p, source: p.source || "wish" }));
  const people = [...input.people].sort((a, b) => (a.hireYmd || "9999-99-99").localeCompare(b.hireYmd || "9999-99-99") || a.name.localeCompare(b.name, "ru"));

  people.forEach((person, index) => {
    const allowance = person.allowance ?? 28;
    let need = allowance - vacationDaysOf(placed, person.userId, input.holidays).vacationDays;
    if (need < 0) {
      notes.push({ userId: person.userId, text: `уже больше нормы (${allowance} дн.), новые дни не добавляю` });
      return;
    }
    if (need === 0) return;
    const notBefore = earliestLegal(person, input.year);
    if (!notBefore) {
      const right = person.hireYmd ? rightStartsOn(person.hireYmd) : "";
      notes.push({ userId: person.userId, text: `право на отпуск${right ? ` с ${right}` : ""} начинается после ${input.year} года, без соглашения дни не ставлю` });
      return;
    }
    const mine = placed.filter((p) => p.userId === person.userId);
    const has14 = mine.some((p) => measurePeriod(p.startYmd, p.endYmd, input.holidays).vacationDays >= 14);
    const chunks: number[] = [];
    if (!has14) {
      if (need < 14) notes.push({ userId: person.userId, text: "часть в 14 дней уже не помещается в остаток нормы" });
      else {
        chunks.push(14);
        need -= 14;
      }
    }
    while (need >= 14) {
      chunks.push(14);
      need -= 14;
    }
    if (need > 0) chunks.push(need);

    let cursor = addDays(yearStart(input.year), (index * 19) % 280);
    if (cursor < notBefore) cursor = notBefore;
    for (const chunk of chunks) {
      const found = findSlot({ ...input, person, chunk, notBefore, cursor, placed });
      if (!found) {
        notes.push({ userId: person.userId, text: `не нашлось окна на ${chunk} дн. без лимита и закрытых периодов` });
        continue;
      }
      placed.push({
        userId: person.userId,
        startYmd: found.start,
        endYmd: found.end,
        source: "proposed",
        agreedEarly: false,
        id: `proposed-${person.userId}-${found.start}`,
      });
      cursor = addDays(found.end, 45);
    }
  });

  return { periods: placed, notes };
}

function earliestLegal(person: PersonCtx, year: number): string | null {
  const start = yearStart(year);
  const end = yearEnd(year);
  const right = person.hireYmd ? rightStartsOn(person.hireYmd) : start;
  const notBefore = right > start ? right : start;
  return notBefore <= end ? notBefore : null;
}

function findSlot(opts: {
  year: number;
  holidays: HolidayMark[];
  blackouts: BlackoutDraft[];
  limit: number;
  mode: ConcurrencyMode;
  person: PersonCtx;
  chunk: number;
  notBefore: string;
  cursor: string;
  placed: PeriodDraft[];
}): { start: string; end: string } | null {
  const lastStart = yearEnd(opts.year);
  const order: string[] = [];
  let d = opts.cursor < opts.notBefore ? opts.notBefore : opts.cursor;
  if (d > lastStart) d = opts.notBefore;
  const pushRange = (from: string, to: string) => {
    let cur = from;
    while (cur <= to) {
      order.push(cur);
      cur = addDays(cur, 1);
    }
  };
  pushRange(d, lastStart);
  if (d > opts.notBefore) pushRange(opts.notBefore, addDays(d, -1));
  for (const start of order) {
    const end = endForVacationDays(start, opts.chunk, opts.holidays);
    if (end > `${opts.year + 1}-01-31`) continue;
    if (start < `${opts.year}-12-01` && end > yearEnd(opts.year)) continue;
    if (hitsBlackout(start, end, opts.blackouts)) continue;
    if (hitsOwn(start, end, opts.person.userId, opts.placed)) continue;
    if (!fitsLimit(start, end, opts.person.userId, opts.placed, opts.limit, opts.mode)) continue;
    return { start, end };
  }
  return null;
}

function hitsBlackout(start: string, end: string, blackouts: BlackoutDraft[]): boolean {
  return blackouts.some((b) => start <= b.endYmd && b.startYmd <= end);
}

function hitsOwn(start: string, end: string, userId: string, placed: PeriodDraft[]): boolean {
  return placed.some((p) => p.userId === userId && start <= p.endYmd && p.startYmd <= end);
}

function fitsLimit(start: string, end: string, userId: string, placed: PeriodDraft[], limit: number, mode: ConcurrencyMode): boolean {
  if (mode === "month_start") {
    const month = start.slice(0, 7);
    const who = new Set(placed.filter((p) => p.startYmd.slice(0, 7) === month).map((p) => p.userId));
    who.add(userId);
    return who.size <= limit;
  }
  const counts = new Map<string, Set<string>>();
  for (const p of placed) {
    let d = p.startYmd > start ? p.startYmd : start;
    const stop = p.endYmd < end ? p.endYmd : end;
    while (d <= stop) {
      const set = counts.get(d) || new Set<string>();
      set.add(p.userId);
      counts.set(d, set);
      d = addDays(d, 1);
    }
  }
  let d = start;
  while (d <= end) {
    const set = counts.get(d) || new Set<string>();
    if (set.size + (set.has(userId) ? 0 : 1) > limit) return false;
    d = addDays(d, 1);
  }
  return true;
}
