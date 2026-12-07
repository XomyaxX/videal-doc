import { addDays, fmtRu } from "./dates";
import { measurePeriod } from "./rules";
import type { HolidayMark, PeriodDraft, VacationStatus } from "./types";

export type VacationMailKind = "collecting" | "approved";

export type VacationMailMember = {
  userId: string;
  email: string;
  name: string;
  status: string;
  deletedAt: Date | string | null;
  periods: PeriodDraft[];
};

export function isActiveMember(user: { status: string; deletedAt?: Date | string | null }): boolean {
  return user.status === "active" && !user.deletedAt;
}

/** Письма наружу только при явном флаге прода или адресе из qa-списка. По умолчанию не отправляем. */
export function vacationMailAllowed(email: string, env: Record<string, string | undefined> = process.env): boolean {
  const addr = email.trim().toLowerCase();
  if (!addr.includes("@")) return false;
  const flag = (env.VACATION_MAIL_ENABLED || "").trim().toLowerCase();
  if (flag === "1" || flag === "true" || flag === "да" || flag === "yes") return true;
  const allow = (env.VACATION_MAIL_ALLOWLIST || "")
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return allow.includes(addr);
}

/** Письмо только при реальном переходе кадровика в collecting или approved, не при том же статусе. */
export function transitionMailKind(from: VacationStatus, to: VacationStatus): VacationMailKind | null {
  if (from === to) return null;
  if (to === "collecting" || to === "approved") return to;
  return null;
}

export function alreadyNotified(
  kind: VacationMailKind,
  flags: { collectingNotifiedAt?: Date | string | null; approvedNotifiedAt?: Date | string | null },
): boolean {
  return kind === "collecting" ? Boolean(flags.collectingNotifiedAt) : Boolean(flags.approvedNotifiedAt);
}

export function formatOwnDates(periods: PeriodDraft[], holidays: HolidayMark[] = []): string {
  const mine = [...periods].sort((a, b) => a.startYmd.localeCompare(b.startYmd));
  if (!mine.length) return "даты пока не запланированы";
  return mine
    .map((p) => {
      const days = measurePeriod(p.startYmd, p.endYmd, holidays).vacationDays;
      return `${fmtRu(p.startYmd)} – ${fmtRu(p.endYmd)} (${days} дн.)`;
    })
    .join("; ");
}

export function vacationMailCopy(opts: {
  kind: VacationMailKind;
  year: number;
  name: string;
  dates: string;
  link: string;
}): { title: string; body: string; text: string; html: string; subject: string } {
  const link = opts.link;
  const dates = opts.dates;
  if (opts.kind === "collecting") {
    const title = `Сбор пожеланий: график отпусков на ${opts.year} год`;
    const body = `Ваши даты: ${dates}. Откройте график и при необходимости поправьте свои периоды.`;
    const text = `${opts.name}, открыт сбор пожеланий по графику отпусков на ${opts.year} год.\n\nВаши даты: ${dates}\n\n${link}`;
    const html = `<p>${escapeHtml(opts.name)}, открыт сбор пожеланий по графику отпусков на ${opts.year} год.</p><p>Ваши даты: ${escapeHtml(dates)}</p><p><a href="${escapeHtml(link)}">Открыть график</a></p>`;
    return { title, body, text, html, subject: `Видеал.Док: ${title}` };
  }
  const title = `Утверждён график отпусков на ${opts.year} год`;
  const body = `Ваши даты: ${dates}. Ознакомьтесь под подпись у кадровика.`;
  const text = `${opts.name}, утверждён график отпусков на ${opts.year} год.\n\nВаши даты: ${dates}\n\nОзнакомьтесь под подпись у кадровика.\n\n${link}`;
  const html = `<p>${escapeHtml(opts.name)}, утверждён график отпусков на ${opts.year} год.</p><p>Ваши даты: ${escapeHtml(dates)}</p><p>Ознакомьтесь под подпись у кадровика.</p><p><a href="${escapeHtml(link)}">Открыть график</a></p>`;
  return { title, body, text, html, subject: `Видеал.Док: ${title}` };
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type DeliverDeps = {
  notify: (opts: { userId: string; title: string; body?: string; link?: string; skipMail?: boolean }) => Promise<unknown>;
  sendMail: (opts: { to: string; subject: string; text: string; html?: string }) => Promise<{ ok: boolean; error?: string }>;
  siteUrl: (path: string) => string;
  env?: Record<string, string | undefined>;
  log?: (msg: string, err?: unknown) => void;
};

export type DeliverResult = { inbox: number; mailed: number; skippedMail: number; failed: number };

/**
 * Внутренние уведомления всем активным участникам; письма — только если разрешено.
 * Сбой SMTP или notify не пробрасывается: смена статуса уже произошла.
 */
export async function deliverVacationTransition(
  opts: {
    kind: VacationMailKind;
    year: number;
    scheduleId: string;
    holidays?: HolidayMark[];
    members: VacationMailMember[];
  },
  deps: DeliverDeps,
): Promise<DeliverResult> {
  const result: DeliverResult = { inbox: 0, mailed: 0, skippedMail: 0, failed: 0 };
  const env = deps.env || process.env;
  const log = deps.log || ((msg, err) => console.error(msg, err || ""));
  const link = deps.siteUrl(`/documents/vacations/${opts.scheduleId}`);
  const holidays = opts.holidays || [];
  const mailedTo = new Set<string>();
  for (const member of opts.members) {
    if (!isActiveMember(member)) continue;
    const dates = formatOwnDates(member.periods.filter((p) => p.userId === member.userId), holidays);
    const copy = vacationMailCopy({ kind: opts.kind, year: opts.year, name: member.name, dates, link });
    try {
      await deps.notify({ userId: member.userId, title: copy.title, body: copy.body, link: `/documents/vacations/${opts.scheduleId}`, skipMail: true });
      result.inbox += 1;
    } catch (e) {
      result.failed += 1;
      log("vacation.notify.inbox", e);
    }
    if (!vacationMailAllowed(member.email, env)) {
      result.skippedMail += 1;
      continue;
    }
    const addr = member.email.trim().toLowerCase();
    if (mailedTo.has(addr)) continue;
    try {
      const sent = await deps.sendMail({ to: member.email, subject: copy.subject, text: copy.text, html: copy.html });
      if (sent.ok) {
        result.mailed += 1;
        mailedTo.add(addr);
      }
      else {
        result.failed += 1;
        log("vacation.notify.mail", sent.error);
      }
    } catch (e) {
      result.failed += 1;
      log("vacation.notify.mail", e);
    }
  }
  return result;
}

export function notifyByYmd(startYmd: string): string {
  return addDays(startYmd, -14);
}

export function startsWithinWeeks(startYmd: string, todayYmd: string, weeks = 3): boolean {
  const last = addDays(todayYmd, weeks * 7);
  return startYmd >= todayYmd && startYmd <= last;
}
