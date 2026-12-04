import { prisma } from "@/lib/prisma";
import { addYmd, fmtTimeOmsk, officeClock } from "@/lib/dates";
import { fullName } from "@/lib/names";
import { leaveCoversYmd, leaveShort, LEAVE_TYPES, isAttendanceRequiredInRange, timesheetMissingCell } from "@/lib/presence";
import { holidayOn } from "@/lib/holiday-days";
import { refreshHolidays } from "@/lib/holidays";
import { SUSPENDED_SHORT, suspendedOn, suspensionsInRange } from "@/lib/suspension";

export const NO_DEPT = "Без отдела";
const WD = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

export function parseMonth(raw: string | null | undefined): string | null {
  if (!raw || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return null;
  return raw;
}

export function monthDays(month: string): string[] {
  const out: string[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addYmd(d, 1)) out.push(d);
  return out;
}

export function isRestDay(ymd: string) {
  return !officeClock(new Date(`${ymd}T12:00:00+06:00`)).weekdayWork;
}

export function weekdayShort(ymd: string) {
  return WD[new Date(`${ymd}T12:00:00Z`).getUTCDay()];
}

export function fmtMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} ч ${m} мин`;
}

export function slugify(s: string) {
  const map: Record<string, string> = { а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"e",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"h",ц:"c",ч:"ch",ш:"sh",щ:"sch",ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya" };
  return s
    .toLocaleLowerCase("ru")
    .split("")
    .map((c) => (c in map ? map[c] : c))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function deptCompare(a: { dept: string; lastName: string; firstName: string }, b: { dept: string; lastName: string; firstName: string }) {
  const an = a.dept === NO_DEPT, bn = b.dept === NO_DEPT;
  if (an !== bn) return an ? 1 : -1;
  return (
    a.dept.localeCompare(b.dept, "ru") ||
    a.lastName.localeCompare(b.lastName, "ru") ||
    a.firstName.localeCompare(b.firstName, "ru")
  );
}

export type TimesheetCell = { text: string; kind: "rest" | "leave" | "none" | "time" | "forgot" | "open" | "empty" | "holiday" };
export const HOLIDAY_SHORT = "праздн.";
export type TimesheetRow = { id: string; name: string; dept: string; cells: Record<string, TimesheetCell>; minutes: number; daysFull: number };

/** departmentId: "" = все, "none" = без отдела, иначе id */
export async function buildTimesheet(month: string, departmentId: string) {
  await refreshHolidays();
  const days = monthDays(month);
  const from = days[0];
  const to = days[days.length - 1];
  const users = await prisma.user.findMany({
    where: {
      deletedAt: null,
      status: "active",
      ...(departmentId === "none" ? { departmentId: null } : departmentId ? { departmentId } : {}),
    },
    include: { role: true, department: true },
  });
  const people = users
    .filter((u) =>
      isAttendanceRequiredInRange(
        { login: u.login, lastName: u.lastName, firstName: u.firstName, roleCode: u.role.code },
        from,
        to,
      ),
    )
    .map((u) => ({
      id: u.id,
      name: fullName(u),
      lastName: u.lastName,
      firstName: u.firstName,
      login: u.login,
      roleCode: u.role.code,
      dept: u.department && !u.department.deletedAt ? u.department.name : NO_DEPT,
    }))
    .sort(deptCompare);
  const ids = people.map((p) => p.id);
  const [att, leaves, susps] = await Promise.all([
    prisma.attendanceDay.findMany({ where: { userId: { in: ids }, ymd: { gte: from, lte: to } } }),
    prisma.hrRequest.findMany({
      where: { authorId: { in: ids }, status: "accepted", type: { in: [...LEAVE_TYPES] } },
      select: { authorId: true, type: true, payloadJson: true },
    }),
    suspensionsInRange(from, to, ids),
  ]);
  const attBy = new Map<string, (typeof att)[number]>();
  for (const a of att) attBy.set(`${a.userId}|${a.ymd}`, a);
  const leaveBy = new Map<string, { type: string; payloadJson: string }[]>();
  for (const l of leaves) {
    const list = leaveBy.get(l.authorId) || [];
    list.push(l);
    leaveBy.set(l.authorId, list);
  }
  const usedLeaves = new Set<string>();
  const rows: TimesheetRow[] = people.map((p) => {
    const cells: Record<string, TimesheetCell> = {};
    let minutes = 0;
    let daysFull = 0;
    for (const d of days) {
      const a = attBy.get(`${p.id}|${d}`);
      const rest = isRestDay(d);
      const away = (leaveBy.get(p.id) || []).find((r) => leaveCoversYmd(r.type, r.payloadJson, d));
      if (suspendedOn(susps, p.id, d) && (!rest || holidayOn(d)?.dayOff)) {
        usedLeaves.add(SUSPENDED_SHORT);
        cells[d] = { text: SUSPENDED_SHORT, kind: "leave" };
      } else if (a?.inAt) {
        let text = fmtTimeOmsk(a.inAt) + "–";
        let kind: TimesheetCell["kind"] = "open";
        if (a.outAt) {
          text += fmtTimeOmsk(a.outAt);
          kind = a.outSource === "forgot" ? "forgot" : "time";
          if (a.outSource === "forgot") text += " забыл";
          const diff = Math.round((a.outAt.getTime() - a.inAt.getTime()) / 60000);
          if (diff > 0) {
            minutes += diff;
            daysFull += 1;
          }
        }
        if (away) {
          const ls = leaveShort(away.type);
          if (ls) {
            text += ` (${ls})`;
            usedLeaves.add(ls);
          }
        }
        cells[d] = { text, kind };
      } else if (away && leaveShort(away.type)) {
        const ls = leaveShort(away.type);
        usedLeaves.add(ls);
        cells[d] = { text: ls, kind: "leave" };
      } else if (holidayOn(d)?.dayOff) {
        usedLeaves.add(HOLIDAY_SHORT);
        cells[d] = { text: HOLIDAY_SHORT, kind: "holiday" };
      } else if (rest) {
        cells[d] = { text: "—", kind: "rest" };
      } else {
        cells[d] = timesheetMissingCell(
          { login: p.login, lastName: p.lastName, firstName: p.firstName, roleCode: p.roleCode },
          d,
          todayGuard(),
        );
      }
    }
    return { id: p.id, name: p.name, dept: p.dept, cells, minutes, daysFull };
  });
  return { days, rows, usedLeaves: [...usedLeaves] };
}

function todayGuard() {
  // будущие рабочие дни месяца — пусто, не «нет»
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Omsk" }).format(new Date());
}

export const LEAVE_LEGEND: [string, string][] = [
  ["отпуск", "ежегодный отпуск"],
  ["больничный", "больничный лист"],
  ["вне офиса", "удалёнка / командировка (согласованная заявка)"],
  ["отгул", "отгул"],
  ["без содерж.", "отпуск без сохранения заработной платы"],
  ["учебный", "учебный отпуск"],
  ["замена", "перенос рабочего дня"],
  ["отстр.", "отстранение от работы"],
  ["праздн.", "праздничный нерабочий день"],
];
