import { prisma } from "./prisma";
import { sendWebPushToUser } from "./push";
import { sendMailToUser, siteUrl } from "./mail";
import { notifyMany } from "./notify";
import { officeClock, utcMonthDay } from "./dates";
import { fullName } from "./names";
import { suspendedUserIds } from "./suspension";
import { refreshHolidays, holidayOn } from "./holidays";

/** Morning window (Asia/Omsk): from 09:00 until 21:00 — catch-up if the app was down at 09:00. */
const FROM_MIN = 9 * 60;
const TO_MIN = 21 * 60;

export const BIRTHDAY_TEMPLATES = [
  "{Имя}, с днём рождения! Пусть год будет щедрым на удачные проекты и хорошие новости. Команда Видеаль.",
  "{Имя}, поздравляем! Здоровья, вдохновения и поменьше дедлайнов. Видеал.Док и коллеги.",
  "С днём рождения, {Имя}! Спасибо, что вы с нами. Пусть всё задуманное сбудется.",
  "{Имя}, сегодня ваш день! Желаем ярких идей, тёплых людей рядом и отличного настроения.",
  "{Дорогой} {Имя}, с днём рождения! Пусть работа радует, а отдых будет настоящим.",
];

export function fillTemplate(t: string, vars: { name: string; holiday?: string; gender?: string }) {
  const dear = vars.gender === "f" ? "Дорогая" : vars.gender === "m" ? "Дорогой" : "Дорогой(ая)";
  return t
    .replace(/\{Имя\}/g, vars.name)
    .replace(/\{Праздник\}/g, vars.holiday || "")
    .replace(/\{Дорогой\}/g, dear);
}

export function holidayTemplate(kind: string) {
  return kind === "corporate"
    ? "{Имя}, поздравляем: {Праздник}!"
    : "{Имя}, поздравляем с праздником — {Праздник}! Хорошего отдыха.";
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** In-app notification + push only (no leader/AHO mail copy like notify()). */
async function notifyQuiet(userId: string, title: string, body: string, link: string) {
  const row = await prisma.notification.create({ data: { userId, title, body, link, urgency: "info" } });
  void sendWebPushToUser(userId, { title, body, link, urgency: "info", id: row.id }).catch((e) =>
    console.error("push.greet", e),
  );
}

async function mailGreeting(user: { id: string; email: string | null }, subject: string, text: string) {
  if (!user.email) return;
  try {
    const href = siteUrl("/");
    const res = await sendMailToUser({
      userId: user.id,
      subject,
      text: `${text}\n\n${href}`,
      html: `<p style="font-size:16px">${esc(text)}</p><p><a href="${esc(href)}">Видеал.Док</a></p>`,
    });
    if (!res.ok) console.error("greet.mail", user.id, res.error);
  } catch (e) {
    console.error("greet.mail", user.id, e instanceof Error ? e.message : e);
  }
}

async function recipients(today: string) {
  const suspended = await suspendedUserIds(today);
  const rows = await prisma.user.findMany({
    where: { deletedAt: null, status: "active" },
    select: { id: true, firstName: true, lastName: true, middleName: true, email: true, gender: true, birthDate: true, departmentId: true, department: { select: { name: true } } },
  });
  return rows.filter((u) => !suspended.has(u.id));
}

/** Atomic once-per-day claim on AppSettings field. */
async function claim(field: "lastBirthdayYmd" | "lastHolidayGreetYmd", today: string) {
  const r = await prisma.appSettings.updateMany({
    where: { id: "default", NOT: { [field]: today } },
    data: { [field]: today },
  });
  return r.count > 0;
}

function inWindow(minutes: number) {
  return minutes >= FROM_MIN && minutes < TO_MIN;
}

export async function tickBirthdayGreetings(now = new Date()) {
  if (process.env.GREETINGS_DISABLED === "1") return;
  const clock = officeClock(now);
  if (!inWindow(clock.minutes)) return;
  const today = clock.ymd;
  const s = await prisma.appSettings.findUnique({ where: { id: "default" } });
  if (!s || s.lastBirthdayYmd === today) return;
  const people = await recipients(today);
  const md = today.slice(5);
  const honorees = people.filter((p) => p.birthDate && utcMonthDay(p.birthDate) === md);
  if (!(await claim("lastBirthdayYmd", today))) return;
  for (const p of honorees) {
    try {
      const tpl = BIRTHDAY_TEMPLATES[Math.floor(Math.random() * BIRTHDAY_TEMPLATES.length)];
      const text = fillTemplate(tpl, { name: p.firstName, gender: p.gender });
      await notifyQuiet(p.id, "С днём рождения!", text, "/profile");
      await mailGreeting(p, `С днём рождения, ${p.firstName}!`, text);
      const colleagues = people.filter(
        (c) => c.id !== p.id && (!p.departmentId || c.departmentId === p.departmentId),
      );
      const dept = p.department?.name ? ` (${p.department.name})` : "";
      await notifyMany(
        colleagues.map((c) => c.id),
        { title: "Сегодня день рождения", body: `${fullName(p)}${dept} — поздравьте коллегу!`, link: `/employees/${p.id}`, urgency: "info" },
      );
    } catch (e) {
      console.error("greet.birthday", p.id, e);
    }
  }
}

export async function tickHolidayGreetings(now = new Date()) {
  if (process.env.GREETINGS_DISABLED === "1") return;
  const clock = officeClock(now);
  if (!inWindow(clock.minutes)) return;
  const today = clock.ymd;
  await refreshHolidays();
  const h = holidayOn(today);
  if (!h || !h.greet) return;
  const s = await prisma.appSettings.findUnique({ where: { id: "default" } });
  if (!s || s.lastHolidayGreetYmd === today) return;
  let greetText: string | null = null;
  try {
    const row = await prisma.holiday.findUnique({ where: { ymd: today } });
    if (row?.deletedAt) return;
    greetText = row?.greetText || null;
  } catch {}
  const people = await recipients(today);
  if (!(await claim("lastHolidayGreetYmd", today))) return;
  const tpl = greetText || holidayTemplate(h.kind);
  let n = 0;
  for (const p of people) {
    try {
      const text = fillTemplate(tpl, { name: p.firstName, holiday: h.title, gender: p.gender });
      await notifyQuiet(p.id, `С праздником: ${h.title}`, text, "/calendar");
      await mailGreeting(p, `С праздником — ${h.title}!`, text);
      n++;
    } catch (e) {
      console.error("greet.holiday", p.id, e);
    }
  }
  console.log("greet.holiday", today, h.title, n);
}

export async function tickGreetings(now = new Date()) {
  await tickHolidayGreetings(now).catch((e) => console.error("greet.holiday", e));
  await tickBirthdayGreetings(now).catch((e) => console.error("greet.birthday", e));
}
