import { fmtRu } from "./dates";
import { isActiveMember } from "./notify-mail";
import { measurePeriod } from "./rules";
import type { HolidayMark, PeriodDraft, VacationPerson, VacationStatus } from "./types";

export type AckMember = VacationPerson & { status?: string; deletedAt?: Date | string | null };

export type AckRow = {
  n: number;
  userId: string;
  name: string;
  position: string;
  periodsText: string;
};

/** Длинные линии подписи кадровика (PDF и DOCX). */
export const ACK_OFFICER_LINE =
  "Ответственный (кадровик): ____________________ / ____________________ / дата";

export type AckSheet = {
  year: number;
  orgName: string;
  docNumber: string;
  approvedYmd: string | null;
  title: string;
  rows: AckRow[];
};

export function canExportAck(opts: { canManage: boolean; status: VacationStatus }): { ok: true } | { ok: false; status: number; error: string } {
  if (!opts.canManage) return { ok: false, status: 403, error: "Лист ознакомления доступен кадровику или администратору" };
  if (opts.status !== "approved") return { ok: false, status: 409, error: "Лист ознакомления доступен после утверждения графика" };
  return { ok: true };
}

export function formatAckPeriods(periods: PeriodDraft[], holidays: HolidayMark[] = []): string {
  const parts = [...periods].sort((a, b) => a.startYmd.localeCompare(b.startYmd));
  if (!parts.length) return "не запланирован";
  return parts
    .map((p) => {
      const days = measurePeriod(p.startYmd, p.endYmd, holidays).vacationDays;
      return `${fmtRu(p.startYmd)} – ${fmtRu(p.endYmd)} (${days} дн.)`;
    })
    .join("; ");
}

export function buildAckSheet(opts: {
  year: number;
  title: string;
  orgName?: string;
  approvedYmd: string | null;
  people: AckMember[];
  periods: PeriodDraft[];
  holidays?: HolidayMark[];
}): AckSheet {
  const holidays = opts.holidays || [];
  const active = opts.people.filter((p) => isActiveMember({ status: p.status || "active", deletedAt: p.deletedAt || null }));
  const rows: AckRow[] = active.map((person, i) => ({
    n: i + 1,
    userId: person.userId,
    name: person.name,
    position: person.position || "",
    periodsText: formatAckPeriods(
      opts.periods.filter((p) => p.userId === person.userId),
      holidays,
    ),
  }));
  return {
    year: opts.year,
    orgName: opts.orgName || "ООО «Видеаль Медиа»",
    docNumber: `ГО-${opts.year}`,
    approvedYmd: opts.approvedYmd,
    title: opts.title,
    rows,
  };
}
