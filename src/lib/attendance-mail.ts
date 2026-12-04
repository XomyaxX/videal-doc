import { prisma } from "./prisma";
import { addYmd, officeClock } from "./dates";
import { sendMailToUser, siteUrl } from "./mail";
import { ATTENDANCE_FROM, onApprovedLeave, isAttendanceRequired } from "./presence";
import { attendanceNoticeAllowed } from "./attendance-notify";
import { activeSuspension } from "./suspension";
import { isOfficeWorkday } from "./holiday-days";

/** Morning window for «вчера не отметили уход» and late window for «нет прихода к 11:00» (Asia/Omsk, minutes). */
const MISSED_OUT_FROM = 8 * 60;
const MISSED_OUT_TO = 11 * 60;
const NO_IN_FROM = 11 * 60 + 5;
const NO_IN_TO = 12 * 60;

function prevWorkday(ymd: string) {
  let d = addYmd(ymd, -1);
  for (let i = 0; i < 14; i++) {
    if (isOfficeWorkday(d)) return d;
    d = addYmd(d, -1);
  }
  return d;
}

function ru(ymd: string) {
  return `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}`;
}

async function alreadySent(userId: string, ymd: string, kind: string) {
  return Boolean(await prisma.attendanceEvent.findFirst({ where: { userId, ymd, kind }, select: { id: true } }));
}

async function markSent(userId: string, ymd: string, kind: string, detail: string) {
  await prisma.attendanceEvent.create({ data: { userId, ymd, kind, detail: detail.slice(0, 300) } });
}

/** Email nudges (v1, no SMS). Leave / suspension silence both. Once per user per day per kind. */
export async function tickAttendanceMail() {
  const clock = officeClock();
  if (!clock.weekdayWork || clock.ymd < ATTENDANCE_FROM) return;
  const inMissed = clock.minutes >= MISSED_OUT_FROM && clock.minutes < MISSED_OUT_TO;
  const inNoIn = clock.minutes >= NO_IN_FROM && clock.minutes < NO_IN_TO;
  if (!inMissed && !inNoIn) return;
  const users = await prisma.user.findMany({
    where: { deletedAt: null, status: "active", email: { not: "" } },
    select: { id: true, login: true, lastName: true, firstName: true, middleName: true, role: { select: { code: true } } },
  });
  const asUser = (u: (typeof users)[number]) => ({
    login: u.login,
    lastName: u.lastName,
    firstName: u.firstName,
    roleCode: u.role.code,
  });
  // Gate by the day we would send (exemption date), not by the past day being mentioned.
  const pool = users.filter((u) => isAttendanceRequired(asUser(u), clock.ymd));
  const link = siteUrl("/arrive");
  for (const u of pool) {
    try {
      if (await activeSuspension(u.id, clock.ymd)) continue;
      const name = [u.firstName, u.middleName].filter(Boolean).join(" ");
      if (inMissed) {
        const y = prevWorkday(clock.ymd);
        if (y >= ATTENDANCE_FROM && !(await alreadySent(u.id, clock.ymd, "mail_missed_out"))) {
          const day = await prisma.attendanceDay.findUnique({ where: { userId_ymd: { userId: u.id, ymd: y } } });
          const open = Boolean(day?.inAt) && (!day?.outAt || day.outSource === "forgot");
          if (open && !(await onApprovedLeave(u.id, y)) && !(await activeSuspension(u.id, y)) && attendanceNoticeAllowed(asUser(u), clock.ymd, "email")) {
            const r = await sendMailToUser({
              userId: u.id,
              subject: `Видеал.Док: не отмечен уход ${ru(y)}`,
              text: `${name}, здравствуйте!\n\n${ru(y)} вы не отметили уход. Отметьте уход или попросите HR/администратора закрыть день.\n\n${link}\n\n— Видеал.Док (письмо отправлено автоматически)`,
            });
            await markSent(u.id, clock.ymd, "mail_missed_out", r.ok ? `ok ${y}` : `fail ${y}: ${r.error || ""}`);
          }
        }
      }
      if (inNoIn && !(await alreadySent(u.id, clock.ymd, "mail_no_in"))) {
        const day = await prisma.attendanceDay.findUnique({ where: { userId_ymd: { userId: u.id, ymd: clock.ymd } } });
        if (!day?.inAt && !(await onApprovedLeave(u.id, clock.ymd)) && attendanceNoticeAllowed(asUser(u), clock.ymd, "email")) {
          const r = await sendMailToUser({
            userId: u.id,
            subject: `Видеал.Док: не отмечен приход ${ru(clock.ymd)}`,
            text: `${name}, здравствуйте!\n\nВы ещё не отметили приход сегодня (${ru(clock.ymd)}). Отметьтесь по QR на телевизоре у входа.\nЕсли вы в отпуске / на больничном — оформите заявление.\n\n${link}\n\n— Видеал.Док (письмо отправлено автоматически)`,
          });
          await markSent(u.id, clock.ymd, "mail_no_in", r.ok ? "ok" : `fail: ${r.error || ""}`);
        }
      }
    } catch (e) {
      console.error("attendance-mail", u.login, e instanceof Error ? e.message : e);
    }
  }
}
