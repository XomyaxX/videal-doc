import { addDays, addMonths, daysInclusive, eachDay, fmtRu, isYmd, monthIn, monthKey, scheduleEnd, yearStart } from "./dates";
import { ANNUAL_VACATION_DAYS, type BlackoutDraft, type HolidayMark, type PeriodDraft, type PersonCtx, STATUTE_112_DATES, type Violation } from "./types";

const STATUTE_112 = new Set(STATUTE_112_DATES);

/**
 * Ст. 120 ТК РФ: отпуск продлевают только нерабочие праздничные дни ст. 112.
 * Нужно dayOff = true, дата (месяц-день) из списка ст. 112 и тип дня не «перенос»/«рабочий»/«сокращённый».
 * Перенесённые выходные (kind = "transfer") — обычные календарные дни отпуска, даже при dayOff = true.
 * Holiday в базе не меняется: табель по-прежнему видит перенос как выходной.
 */
export function extendsVacation(h: HolidayMark): boolean {
  if (!h.dayOff) return false;
  if (h.kind === "transfer" || h.kind === "workday_override" || h.kind === "short_day" || h.kind === "corporate") return false;
  return STATUTE_112.has(h.ymd.slice(5));
}

/** Дни, которые не входят в дни отпуска и продлевают его (см. extendsVacation). */
export function dayOffSet(holidays: HolidayMark[]): Set<string> {
  const set = new Set<string>();
  for (const h of holidays) if (extendsVacation(h)) set.add(h.ymd);
  return set;
}

export type PeriodMeasure = { vacationDays: number; holidayDays: number; calendarDays: number };

/** Ст. 120: праздник ст. 112 не входит в дни отпуска. Перенесённый выходной и сокращённый день входят. */
export function measurePeriod(start: string, end: string, holidays: HolidayMark[]): PeriodMeasure {
  if (!isYmd(start) || !isYmd(end) || start > end) return { vacationDays: 0, holidayDays: 0, calendarDays: 0 };
  const off = dayOffSet(holidays);
  let holidayDays = 0;
  for (const d of eachDay(start, end)) if (off.has(d)) holidayDays++;
  const calendarDays = daysInclusive(start, end);
  return { vacationDays: calendarDays - holidayDays, holidayDays, calendarDays };
}

/** Последний день отсутствия, если с start нужно набрать ровно vacationDays дней отпуска. */
export function endForVacationDays(start: string, vacationDays: number, holidays: HolidayMark[]): string {
  if (!isYmd(start) || vacationDays < 1) throw new Error("bad span");
  const off = dayOffSet(holidays);
  let left = vacationDays;
  let d = start;
  for (let guard = 0; guard < 800; guard++) {
    if (!off.has(d)) left--;
    if (left === 0) return d;
    d = addDays(d, 1);
  }
  return d;
}

/** Право на первый отпуск: дата приёма + 6 календарных месяцев, этот день уже можно. */
export function rightStartsOn(hireYmd: string): string {
  return addMonths(hireYmd, 6);
}

export function vacationDaysOf(periods: PeriodDraft[], userId: string, holidays: HolidayMark[]): PeriodMeasure {
  let vacationDays = 0;
  let holidayDays = 0;
  let calendarDays = 0;
  for (const p of periods) {
    if (p.userId !== userId) continue;
    const m = measurePeriod(p.startYmd, p.endYmd, holidays);
    vacationDays += m.vacationDays;
    holidayDays += m.holidayDays;
    calendarDays += m.calendarDays;
  }
  return { vacationDays, holidayDays, calendarDays };
}

/**
 * Лимит документа. Без других графиков — всегда 28.
 * priorUsed — дни отпуска в других графиках того рабочего года, который действует 1 января
 * (или с даты приёма, если человека приняли уже в этом году).
 */
export function allowanceFromPrior(priorUsed: number): number {
  return ANNUAL_VACATION_DAYS - priorUsed;
}

export function workingYearContaining(hireYmd: string, onYmd: string): { start: string; end: string } | null {
  if (!isYmd(hireYmd) || !isYmd(onYmd) || onYmd < hireYmd) return null;
  let start = hireYmd;
  for (let guard = 0; guard < 80; guard++) {
    const next = addMonths(start, 12);
    if (next > onYmd) break;
    start = next;
  }
  return { start, end: addDays(addMonths(start, 12), -1) };
}

export function priorUsedInWorkingYear(opts: {
  hireYmd: string | null;
  scheduleYear: number;
  holidays: HolidayMark[];
  otherPeriods: PeriodDraft[];
}): number {
  if (!opts.hireYmd || opts.otherPeriods.length === 0) return 0;
  const jan = yearStart(opts.scheduleYear);
  const wy = opts.hireYmd > jan ? { start: opts.hireYmd, end: addDays(addMonths(opts.hireYmd, 12), -1) } : workingYearContaining(opts.hireYmd, jan);
  if (!wy) return 0;
  let n = 0;
  for (const p of opts.otherPeriods) {
    const start = p.startYmd > wy.start ? p.startYmd : wy.start;
    const end = p.endYmd < wy.end ? p.endYmd : wy.end;
    if (start <= end) n += measurePeriod(start, end, opts.holidays).vacationDays;
  }
  return n;
}

/**
 * Какие графики входят в «другие графики этого рабочего года» для нормы 28 дней (ст. 115 ТК РФ).
 * Учитываются только утверждённые и не удалённые, кроме текущего. Черновик, сбор пожеланий и согласование —
 * ещё не отпуск: несколько черновиков на один год не вычитают дни друг у друга.
 */
export function countsForYearLimit(
  schedule: { id: string; status: string; deletedAt?: Date | string | null },
  currentScheduleId: string,
): boolean {
  return schedule.id !== currentScheduleId && schedule.status === "approved" && !schedule.deletedAt;
}

/**
 * Изменение — только удаление частей: каждая оставшаяся часть совпадает с прежней, частей стало меньше.
 * Удаление не добавляет дней и не увеличивает число людей в отпуске, поэтому правила его не блокируют
 * (оставшиеся нарушения подсвечиваются на ленте).
 */
export function isPureRemoval(before: PeriodDraft[], next: PeriodDraft[]): boolean {
  if (next.length >= before.length) return false;
  const left = before.map((p) => `${p.startYmd}|${p.endYmd}`);
  for (const p of next) {
    const i = left.indexOf(`${p.startYmd}|${p.endYmd}`);
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

type RuleInput = {
  year: number;
  holidays: HolidayMark[];
  blackouts: BlackoutDraft[];
  limit: number;
  mode: "simultaneous" | "month_start";
  people: PersonCtx[];
  periods: PeriodDraft[];
};

export function validatePeriods(input: RuleInput, focusUserId?: string): Violation[] {
  const people = new Map(input.people.map((p) => [p.userId, p]));
  const ids = focusUserId ? [focusUserId] : [...new Set(input.periods.map((p) => p.userId))];
  const out: Violation[] = [];
  for (const userId of ids) {
    const person = people.get(userId);
    const mine = input.periods.filter((p) => p.userId === userId);
    out.push(...validatePerson(input, userId, person, mine));
  }
  return out;
}

function validatePerson(input: RuleInput, userId: string, person: PersonCtx | undefined, mine: PeriodDraft[]): Violation[] {
  const out: Violation[] = [];
  const name = person?.name || "Сотрудник";
  for (const p of mine) {
    if (!isYmd(p.startYmd) || !isYmd(p.endYmd) || p.startYmd > p.endYmd) {
      out.push({ code: "range", severity: "hard", userId, message: "Дата начала отпуска позже даты конца." });
      continue;
    }
    if (p.startYmd < yearStart(input.year) || p.endYmd > scheduleEnd(input.year)) {
      out.push({
        code: "outside",
        severity: "hard",
        userId,
        message: `Отпуск ${fmtRu(p.startYmd)}–${fmtRu(p.endYmd)} выходит за год графика (допускается хвост до 31 января следующего года).`,
      });
    }
    for (const b of input.blackouts) {
      if (rangesOverlap(p.startYmd, p.endYmd, b.startYmd, b.endYmd)) {
        out.push({
          code: "blackout",
          severity: "hard",
          userId,
          message: `Закрытый период «${b.title}»: ${b.reason || "в это время отпуск не ставят"}.`,
        });
      }
    }
  }
  const sorted = mine.filter((p) => isYmd(p.startYmd) && isYmd(p.endYmd) && p.startYmd <= p.endYmd).sort((a, b) => a.startYmd.localeCompare(b.startYmd));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startYmd <= sorted[i - 1].endYmd) {
      out.push({ code: "overlap", severity: "hard", userId, message: `Части отпуска ${name} пересекаются. Их можно склеить в одну.` });
      break;
    }
  }

  if (sorted.length > 0) {
    const measured = sorted.map((p) => measurePeriod(p.startYmd, p.endYmd, input.holidays));
    const used = measured.reduce((s, m) => s + m.vacationDays, 0);
    const allowance = person?.allowance ?? ANNUAL_VACATION_DAYS;
    if (used > allowance) {
      const prior = person?.priorUsed ?? 0;
      const priorText = prior > 0 ? ` В этом рабочем году в других графиках уже есть ${prior} дн., поэтому сейчас можно не больше ${allowance}.` : "";
      const over = prior > ANNUAL_VACATION_DAYS ? ` Перерасход по рабочему году: ${prior - ANNUAL_VACATION_DAYS} дн.` : "";
      out.push({
        code: "over_quota",
        severity: "hard",
        userId,
        message: `Получается ${used} дней отпуска при норме ${ANNUAL_VACATION_DAYS} (сейчас доступно ${allowance}). Ст. 115 ТК РФ.${priorText}${over}`,
      });
    }
    if (!measured.some((m) => m.vacationDays >= 14)) {
      out.push({
        code: "no_14",
        severity: "hard",
        userId,
        message: "Ни одна часть отпуска не достигает 14 календарных дней. Ст. 125 ТК РФ: хотя бы одна часть должна быть не короче 14 дней.",
      });
    }
    if (person?.hireYmd && isYmd(person.hireYmd)) {
      const right = rightStartsOn(person.hireYmd);
      const early = sorted.filter((p) => p.startYmd < right && !p.agreedEarly);
      if (early.length) {
        out.push({
          code: "too_early",
          severity: "soft",
          userId,
          message: `Стаж меньше шести месяцев: отпуск с ${fmtRu(early[0].startYmd)} раньше ${fmtRu(right)}. Ст. 122 ТК РФ разрешает это только по соглашению сторон. Право на отпуск появляется ${fmtRu(right)}.`,
        });
      }
    }
  }

  out.push(...concurrencyViolations(input, userId));
  return out;
}

function rangesOverlap(a1: string, a2: string, b1: string, b2: string): boolean {
  return a1 <= b2 && b1 <= a2;
}

export function concurrencyViolations(input: RuleInput, focusUserId: string): Violation[] {
  const names = new Map(input.people.map((p) => [p.userId, p.name]));
  const label = (id: string) => names.get(id) || "сотрудник";
  if (input.mode === "month_start") {
    const byMonth = new Map<string, Map<string, string>>();
    for (const p of input.periods) {
      if (!isYmd(p.startYmd)) continue;
      const key = monthKey(p.startYmd);
      const bucket = byMonth.get(key) || new Map<string, string>();
      bucket.set(p.userId, p.startYmd);
      byMonth.set(key, bucket);
    }
    const out: Violation[] = [];
    const seen = new Set<string>();
    for (const p of input.periods) {
      if (p.userId !== focusUserId || !isYmd(p.startYmd)) continue;
      const key = monthKey(p.startYmd);
      if (seen.has(key)) continue;
      seen.add(key);
      const bucket = byMonth.get(key);
      if (!bucket || bucket.size <= input.limit) continue;
      const who = [...bucket.keys()].filter((id) => id !== focusUserId).map(label);
      out.push({
        code: "concurrency",
        severity: "hard",
        userId: focusUserId,
        message: `В ${monthIn(p.startYmd)} отпуск начинается у ${bucket.size} человек (лимит ${input.limit}): ${who.join(", ") || label(focusUserId)}.`,
      });
    }
    return out;
  }

  const worst = worstSimultaneousDay(input.periods, focusUserId, input.limit);
  if (!worst) return [];
  const who = worst.userIds.filter((id) => id !== focusUserId).map(label);
  return [
    {
      code: "concurrency",
      severity: "hard",
      userId: focusUserId,
      message: `${fmtRu(worst.ymd)} уже в отпуске ${who.join(", ")} — вместе получается ${worst.userIds.length} при лимите ${input.limit} одновременно.`,
    },
  ];
}

function worstSimultaneousDay(periods: PeriodDraft[], focusUserId: string, limit: number): { ymd: string; userIds: string[] } | null {
  const mine = periods.filter((p) => p.userId === focusUserId && isYmd(p.startYmd) && isYmd(p.endYmd) && p.startYmd <= p.endYmd);
  if (!mine.length) return null;
  const occupancy = new Map<string, Set<string>>();
  for (const p of periods) {
    if (!isYmd(p.startYmd) || !isYmd(p.endYmd) || p.startYmd > p.endYmd) continue;
    for (const d of eachDay(p.startYmd, p.endYmd)) {
      const set = occupancy.get(d) || new Set<string>();
      set.add(p.userId);
      occupancy.set(d, set);
    }
  }
  let worst: { ymd: string; userIds: string[] } | null = null;
  const seen = new Set<string>();
  for (const p of mine) {
    for (const d of eachDay(p.startYmd, p.endYmd)) {
      if (seen.has(d)) continue;
      seen.add(d);
      const ids = [...(occupancy.get(d) || [])];
      if (ids.length > limit && (!worst || ids.length > worst.userIds.length)) worst = { ymd: d, userIds: ids };
    }
  }
  return worst;
}

export function hardAndSoft(list: Violation[]): { hard: Violation[]; soft: Violation[] } {
  return { hard: list.filter((v) => v.severity === "hard"), soft: list.filter((v) => v.severity === "soft") };
}

export function counterText(measure: PeriodMeasure, allowance = ANNUAL_VACATION_DAYS): string {
  const base = `использовано ${measure.vacationDays} из ${ANNUAL_VACATION_DAYS}, праздники +${measure.holidayDays}`;
  if (allowance === ANNUAL_VACATION_DAYS) return base;
  if (allowance < ANNUAL_VACATION_DAYS) return `${base}. С учётом уже взятого доступно ${allowance}`;
  return base;
}
