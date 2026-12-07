import { fmtRu } from "./dates";
import { isActiveMember, notifyByYmd, startsWithinWeeks } from "./notify-mail";
import { measurePeriod } from "./rules";
import type { HolidayMark, PeriodDraft, VacationPerson, VacationStatus } from "./types";

export type NoticeMember = VacationPerson & { status?: string; deletedAt?: Date | string | null };

export type Notice123Item = {
  periodId: string;
  userId: string;
  name: string;
  position: string;
  startYmd: string;
  endYmd: string;
  vacationDays: number;
  notifyByYmd: string;
  startsInDays: number;
  overdue: boolean;
};

export type Notice123Doc = {
  orgName: string;
  year: number;
  docNumber: string;
  issuedYmd: string;
  employeeName: string;
  position: string;
  startYmd: string;
  endYmd: string;
  vacationDays: number;
  scheduleTitle: string;
};

export function canExportNotice123(opts: { canManage: boolean; status: VacationStatus }): { ok: true } | { ok: false; status: number; error: string } {
  if (!opts.canManage) return { ok: false, status: 403, error: "Уведомления по ст. 123 доступны кадровику или администратору" };
  if (opts.status !== "approved") return { ok: false, status: 409, error: "Список уведомлений доступен после утверждения графика" };
  return { ok: true };
}

export function upcomingNotices(opts: {
  todayYmd: string;
  weeks?: number;
  people: NoticeMember[];
  periods: (PeriodDraft & { id: string })[];
  holidays?: HolidayMark[];
}): Notice123Item[] {
  const weeks = opts.weeks ?? 3;
  const holidays = opts.holidays || [];
  const byId = new Map(opts.people.map((p) => [p.userId, p]));
  const items: Notice123Item[] = [];
  for (const period of opts.periods) {
    const person = byId.get(period.userId);
    if (!person) continue;
    if (!isActiveMember({ status: person.status || "active", deletedAt: person.deletedAt || null })) continue;
    if (!startsWithinWeeks(period.startYmd, opts.todayYmd, weeks)) continue;
    const days = measurePeriod(period.startYmd, period.endYmd, holidays).vacationDays;
    const by = notifyByYmd(period.startYmd);
    const startsInDays = Math.round((Date.parse(period.startYmd + "T00:00:00Z") - Date.parse(opts.todayYmd + "T00:00:00Z")) / 86400000);
    items.push({
      periodId: period.id,
      userId: person.userId,
      name: person.name,
      position: person.position || "",
      startYmd: period.startYmd,
      endYmd: period.endYmd,
      vacationDays: days,
      notifyByYmd: by,
      startsInDays,
      overdue: opts.todayYmd > by,
    });
  }
  return items.sort((a, b) => a.startYmd.localeCompare(b.startYmd) || a.name.localeCompare(b.name, "ru"));
}

export function notice123Doc(opts: {
  orgName?: string;
  year: number;
  issuedYmd: string;
  scheduleTitle: string;
  person: { name: string; position: string };
  period: { id: string; startYmd: string; endYmd: string };
  holidays?: HolidayMark[];
}): Notice123Doc {
  const days = measurePeriod(opts.period.startYmd, opts.period.endYmd, opts.holidays || []).vacationDays;
  return {
    orgName: opts.orgName || "ООО «Видеаль Медиа»",
    year: opts.year,
    docNumber: `УО-${opts.year}-${opts.period.id.slice(-6)}`,
    issuedYmd: opts.issuedYmd,
    employeeName: opts.person.name,
    position: opts.person.position || "",
    startYmd: opts.period.startYmd,
    endYmd: opts.period.endYmd,
    vacationDays: days,
    scheduleTitle: opts.scheduleTitle,
  };
}

export function noticeWindowLabel(item: Notice123Item): string {
  const due = `уведомить не позднее ${fmtRu(item.notifyByYmd)}`;
  return item.overdue ? `${due} (срок прошёл)` : due;
}
