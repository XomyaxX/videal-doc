import { prisma } from "./prisma";
import { suspendedUserIds } from "./suspension";
import { isOfficeWorkday } from "./holiday-days";
import { officeYmd } from "./dates";
import { inferGender } from "./gender";
import { fullName } from "./names";
import { notify } from "./notify";
import { isAttendanceRequired } from "./presence";
import { attendanceNoticeAllowed } from "./attendance-notify";
import { userCan, type SessionUser } from "./types";
import { assigneesFor, pendingEpoch, planEpochSync, type DutyEpoch, type DutyKind, type SyncPlan } from "./duty-rotation";

export const DUTY = {
  trash: { kind: "trash" as const, title: "Вынос мусора", gender: "m" as const, line: "выносите мусор" },
  clean: { kind: "clean" as const, title: "Уборка", gender: "f" as const, line: "уборка за вами" },
};

const WEEKDAY_RU = ["", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
const WEEKDAY_SHORT = ["", "пн", "вт", "ср", "чт", "пт", "сб", "вс"];

function isSublead(p: { role: { code: string }; position: { name: string } | null }) {
  if (p.role.code === "sublead") return true;
  const pos = (p.position?.name || "").toLocaleLowerCase("ru");
  return pos.includes("субруковод") || pos.includes("суб-руковод");
}

function isJournalExempt(
  p: {
    login: string;
    lastName: string;
    firstName: string;
    role: { code: string };
    department: { name: string } | null;
    position: { name: string } | null;
  },
  ymd: string,
) {
  if (isSublead(p)) return false;
  if (["manager", "admin", "superadmin", "aho", "remote"].includes(p.role.code)) return true;
  if ((p.login || "").toLowerCase() === "balova") return true;
  if (p.lastName === "Балова" && p.firstName === "Ирина") return true;
  const n = (p.department?.name || "").toLowerCase();
  if (n.includes("хозяйствен") || n === "ахо" || n.includes("кадр")) return true;
  const pos = (p.position?.name || "").toLowerCase();
  if (pos.includes("руководител") || pos.includes("директор")) return true;
  // Role gate only (empty name): TIMESHEET_SKIP must not rewrite historical duty/journal lists.
  return !isAttendanceRequired({ roleCode: p.role.code }, ymd);
}

function isCleanExempt(p: { lastName: string; firstName: string; middleName?: string | null }) {
  return p.lastName === "Беляева" && p.firstName === "Ксения";
}

function isDutyExempt(
  p: {
    login: string;
    lastName: string;
    firstName: string;
    middleName?: string | null;
    role: { code: string };
    department: { name: string } | null;
    position: { name: string } | null;
  },
  gender: "m" | "f" | undefined,
  ymd: string,
) {
  if (gender === "f" && isCleanExempt(p)) return true;
  return isJournalExempt(p, ymd);
}

export function mondayOfYmd(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() - (dow - 1));
  return dt.toISOString().slice(0, 10);
}

export function addDaysYmd(ymd: string, days: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function weekdayIso(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCDay() || 7;
}

export function isWorkday(ymd: string) {
  return isOfficeWorkday(ymd);
}

export function weekIndex(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/** Consecutive workdays (Mon–Fri) so the trash roster rides day by day, not week by week. */
export function workdayIndex(ymd: string) {
  const dow = Math.min(weekdayIso(ymd), 5);
  return (Math.abs(weekIndex(ymd)) - 1) * 5 + (dow - 1);
}

export function fmtWeek(mon: string) {
  const fri = addDaysYmd(mon, 4);
  const a = mon.split("-");
  const b = fri.split("-");
  return `${Number(a[2])}–${Number(b[2])} ${monthRu(Number(a[1]))} ${a[0]}`;
}

export function fmtDay(ymd: string) {
  const [y, m, d] = ymd.split("-");
  return `${Number(d)} ${monthRu(Number(m))} ${y}, ${WEEKDAY_RU[weekdayIso(ymd)]}`;
}

export function fmtDayShort(ymd: string) {
  const [y, m, d] = ymd.split("-");
  return `${WEEKDAY_SHORT[weekdayIso(ymd)]} ${Number(d)} ${monthRu(Number(m))}`;
}

function monthRu(n: number) {
  return ["", "января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"][n];
}

export type DutyPerson = { id: string; name: string; lastName: string; firstName: string; photoFileId: string; departmentId?: string | null; departmentName?: string };

function personGender(p: { gender: string; login: string; firstName: string; middleName: string }): "m" | "f" | "" {
  if (p.gender === "m" || p.gender === "f") return p.gender;
  return inferGender(p);
}

export async function officeStaff(range?: { ymd?: string; from?: string; to?: string }): Promise<DutyPerson[]> {
  const from = range?.from || range?.ymd || officeYmd();
  const to = range?.to || range?.ymd || from;
  const people = await prisma.user.findMany({
    where: { deletedAt: null, status: "active" },
    include: { role: true, department: true, position: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return people
    .filter((p) => !isJournalExempt(p, from) || !isJournalExempt(p, to))
    .map((p) => ({
      id: p.id,
      name: fullName(p),
      lastName: p.lastName,
      firstName: p.firstName,
      photoFileId: p.photoFileId,
      departmentId: p.departmentId,
      departmentName: p.department && !p.department.deletedAt ? p.department.name : "",
    }));
}

export async function dutyRoster(gender: "m" | "f", ymd = officeYmd()): Promise<DutyPerson[]> {
  const people = await prisma.user.findMany({
    where: { deletedAt: null, status: "active" },
    include: { role: true, department: true, position: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return people
    .filter((p) => !isDutyExempt(p, gender, ymd) && personGender(p) === gender)
    .map((p) => ({
      id: p.id,
      name: fullName(p),
      lastName: p.lastName,
      firstName: p.firstName,
      photoFileId: p.photoFileId,
    }));
}

export function pickByWeek(roster: DutyPerson[], ymd: string) {
  if (!roster.length) return null;
  return roster[Math.abs(weekIndex(ymd)) % roster.length];
}

export type DutyOverrides = Record<string, { clean?: string[]; trash?: string }>;

export function canEditDuty(user: SessionUser) {
  return user.roleCode === "admin" || user.roleCode === "superadmin" || userCan(user, "admin.settings");
}

async function loadDutyOverrides(): Promise<DutyOverrides> {
  const s = await prisma.appSettings.findUnique({ where: { id: "default" }, select: { dutyOverrides: true } });
  try {
    const raw = JSON.parse(s?.dutyOverrides || "{}") as DutyOverrides;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function byIds(roster: DutyPerson[], ids: string[] | undefined) {
  if (!ids?.length) return null;
  const found = ids
    .map((id) => roster.find((p) => p.id === id))
    .filter((p): p is DutyPerson => Boolean(p));
  return found.length ? found : null;
}

export function pickByWorkday(roster: DutyPerson[], ymd: string, overrides: DutyOverrides = {}, epochs?: DutyEpoch[]) {
  const over = overrides[ymd]?.trash;
  if (over) {
    const p = roster.find((x) => x.id === over);
    if (p) return p;
  }
  if (!roster.length || !isWorkday(ymd)) return null;
  if (epochs?.length) {
    // Устойчивая ротация: очередь хранится в эпохах; ушедшего из состава заменяем только в его слоте.
    const [id] = assigneesFor("trash", epochs, ymd, new Set(roster.map((p) => p.id)));
    return roster.find((p) => p.id === id) ?? null;
  }
  return roster[Math.abs(workdayIndex(ymd)) % roster.length];
}

export function isCleanDay(ymd: string) {
  const d = weekdayIso(ymd);
  return (d === 2 || d === 5) && isOfficeWorkday(ymd);
}

/** Consecutive Tue/Fri slots so the cleaning pair rides, not a fixed couple. */
export function cleanSlotIndex(ymd: string) {
  const dow = weekdayIso(ymd);
  const inWeek = dow >= 5 ? 1 : 0;
  return (Math.abs(weekIndex(ymd)) - 1) * 2 + inWeek;
}

export function pickCleanPair(roster: DutyPerson[], ymd: string, overrides: DutyOverrides = {}, epochs?: DutyEpoch[]): DutyPerson[] {
  const over = byIds(roster, overrides[ymd]?.clean);
  if (over) return over;
  if (!roster.length || !isCleanDay(ymd)) return [];
  if (epochs?.length) {
    const ids = assigneesFor("clean", epochs, ymd, new Set(roster.map((p) => p.id)));
    return ids.map((id) => roster.find((p) => p.id === id)).filter((p): p is DutyPerson => Boolean(p));
  }
  if (roster.length === 1) return [roster[0]];
  const slot = Math.abs(cleanSlotIndex(ymd));
  const a = roster[(slot * 2) % roster.length];
  const b = roster[(slot * 2 + 1) % roster.length];
  if (a.id === b.id) return [a];
  return [a, b];
}

export function pickDuty(roster: DutyPerson[], ymd: string) {
  return pickByWeek(roster, ymd);
}

export type DutyEpochs = { trash: DutyEpoch[]; clean: DutyEpoch[] };

function parseOrder(raw: string): string[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

async function loadEpochs(kind: DutyKind): Promise<DutyEpoch[]> {
  const rows = await prisma.dutyEpoch.findMany({ where: { kind }, orderBy: { startYmd: "asc" } });
  return rows.map((r) => ({ kind, startYmd: r.startYmd, order: parseOrder(r.order) }));
}

async function applyEpochPlan(plan: Exclude<SyncPlan, { action: "none" }>) {
  const { epoch, reason } = plan;
  const data = { kind: epoch.kind, startYmd: epoch.startYmd, order: JSON.stringify(epoch.order), reason };
  if (plan.action === "replace") {
    await prisma.$transaction([
      prisma.dutyEpoch.deleteMany({ where: { kind: epoch.kind, startYmd: { gte: epoch.startYmd } } }),
      prisma.dutyEpoch.create({ data }),
    ]);
  } else {
    await prisma.dutyEpoch.create({ data });
  }
}

/**
 * Сверяет состав ротации с сохранёнными эпохами; при изменении состава новая эпоха стартует через
 * 14 дней, график этих дней не пересчитывается. null — таблицы нет (миграция не накатана): тогда
 * работает прежняя формула, сайт не падает.
 */
export async function syncDutyEpochs(men: DutyPerson[], women: DutyPerson[], today = officeYmd()): Promise<DutyEpochs | null> {
  try {
    const out: DutyEpochs = { trash: [], clean: [] };
    for (const [kind, roster] of [["trash", men], ["clean", women]] as const) {
      let epochs = await loadEpochs(kind);
      for (let attempt = 0; attempt < 3; attempt++) {
        const plan = planEpochSync(kind, epochs, roster.map((p) => p.id), today);
        if (plan.action === "none") break;
        try {
          await applyEpochPlan(plan);
        } catch (e) {
          // параллельный запрос успел создать ту же эпоху — читаем заново и сверяем ещё раз
          if (typeof e === "object" && e && (e as { code?: string }).code === "P2002") {
            epochs = await loadEpochs(kind);
            continue;
          }
          throw e;
        }
        epochs = await loadEpochs(kind);
        break;
      }
      out[kind] = epochs;
    }
    return out;
  } catch (e) {
    console.error("duty: эпохи ротации недоступны, работает прежняя формула:", e instanceof Error ? e.message : e);
    return null;
  }
}

export type DutyPending = { startYmd: string; label: string; names: string[] } | null;

function pendingFor(epochs: DutyEpoch[] | undefined, roster: DutyPerson[], today: string): DutyPending {
  if (!epochs) return null;
  const p = pendingEpoch(epochs, today);
  if (!p) return null;
  const names = p.added.map((id) => roster.find((x) => x.id === id)?.name).filter((n): n is string => Boolean(n));
  return { startYmd: p.epoch.startYmd, label: fmtDayShort(p.epoch.startYmd), names };
}

export async function setDutyOverride(opts: { ymd: string; kind: "trash" | "clean"; ids: string[] }) {
  const ymd = opts.ymd.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new Error("Неверная дата");
  const [men, women, overrides] = await Promise.all([dutyRoster("m", ymd), dutyRoster("f", ymd), loadDutyOverrides()]);
  const epochs = await syncDutyEpochs(men, women);
  const day = { ...(overrides[ymd] || {}) };
  const ids = [...new Set(opts.ids.filter(Boolean))];

  if (opts.kind === "trash") {
    if (!isWorkday(ymd)) throw new Error("Мусор только в рабочий день");
    if (!ids.length) delete day.trash;
    else {
      if (ids.length !== 1) throw new Error("На мусор — один человек");
      if (!men.some((p) => p.id === ids[0])) throw new Error("Этот сотрудник не в мужской ротации");
      const natural = pickByWorkday(men, ymd, {}, epochs?.trash);
      if (natural?.id === ids[0]) delete day.trash;
      else day.trash = ids[0];
    }
  } else {
    if (!isCleanDay(ymd)) throw new Error("Уборка только во вторник и пятницу");
    if (!ids.length) delete day.clean;
    else {
      if (ids.length > 2) throw new Error("На уборку — не больше двух");
      if (ids.some((id) => !women.some((p) => p.id === id))) throw new Error("Этот сотрудник не в женской ротации");
      const natural = pickCleanPair(women, ymd, {}, epochs?.clean);
      const same =
        natural.length === ids.length &&
        natural.every((p) => ids.includes(p.id)) &&
        ids.every((id) => natural.some((p) => p.id === id));
      if (same) delete day.clean;
      else day.clean = ids;
    }
  }

  if (!day.trash && !day.clean?.length) delete overrides[ymd];
  else overrides[ymd] = day;

  await prisma.appSettings.update({
    where: { id: "default" },
    data: { dutyOverrides: JSON.stringify(overrides) },
  });
  return overrides;
}

async function loadEpochsSafe(): Promise<DutyEpochs | null> {
  try {
    return { trash: await loadEpochs("trash"), clean: await loadEpochs("clean") };
  } catch {
    return null;
  }
}

export async function dutyForWeek(ymd = officeYmd()) {
  const mon = mondayOfYmd(ymd);
  const [men, women, overrides, susp] = await Promise.all([
    dutyRoster("m", ymd),
    dutyRoster("f", ymd),
    loadDutyOverrides(),
    suspendedUserIds(ymd),
  ]);
  const today = officeYmd();
  const epochs = ymd === today ? await syncDutyEpochs(men, women, today) : await loadEpochsSafe();
  // Отстранённые снимаются со слота (без авто-переназначения): слот пуст.
  const trashPick = pickByWorkday(men, ymd, overrides, epochs?.trash);
  const cleanPick = pickCleanPair(women, ymd, overrides, epochs?.clean);
  return {
    monday: mon,
    friday: addDaysYmd(mon, 4),
    label: fmtWeek(mon),
    today: ymd,
    todayLabel: fmtDay(ymd),
    trash: trashPick && !susp.has(trashPick.id) ? trashPick : null,
    clean: cleanPick.filter((p) => !susp.has(p.id)),
    men,
    women,
    overrides,
    epochs,
    pending: { trash: pendingFor(epochs?.trash, men, today), clean: pendingFor(epochs?.clean, women, today) },
  };
}

/** Compact duty for today (Omsk) — for /qr board, home banner and /arrive. */
export type DutyToday = {
  ymd: string;
  workday: boolean;
  trash: { id: string; name: string } | null;
  clean: { id: string; name: string }[];
  labels: { trash: string; clean: string };
};

export async function dutyToday(ymd = officeYmd()): Promise<DutyToday> {
  const labels = { trash: DUTY.trash.title, clean: DUTY.clean.title };
  if (!isWorkday(ymd)) return { ymd, workday: false, trash: null, clean: [], labels };
  const cur = await dutyForWeek(ymd);
  return {
    ymd,
    workday: true,
    trash: cur.trash ? { id: cur.trash.id, name: cur.trash.name } : null,
    clean: cur.clean.map((p) => ({ id: p.id, name: p.name })),
    labels,
  };
}

/** Roles of one user today; label like «Вынос мусора / Уборка». */
export function dutyRolesFor(d: DutyToday, userId: string) {
  const trash = d.trash?.id === userId;
  const clean = d.clean.some((p) => p.id === userId);
  const label = [trash ? d.labels.trash : "", clean ? d.labels.clean : ""].filter(Boolean).join(" / ");
  return { trash, clean, label };
}

/** 17:40–18:20 Asia/Omsk window for the TV card. */
export function inDutyBoardWindow(now = new Date()) {
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Omsk", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const [h, m] = hm.split(":").map(Number);
  const mins = h * 60 + m;
  return mins >= 17 * 60 + 40 && mins < 18 * 60 + 20;
}

export function upcomingWeeks(roster: DutyPerson[], fromYmd: string, count = 12) {
  const mon0 = mondayOfYmd(fromYmd);
  const rows: { monday: string; friday: string; label: string; person: DutyPerson | null }[] = [];
  for (let i = 0; i < count; i++) {
    const monday = addDaysYmd(mon0, i * 7);
    rows.push({
      monday,
      friday: addDaysYmd(monday, 4),
      label: fmtWeek(monday),
      person: pickByWeek(roster, monday),
    });
  }
  return rows;
}

export function upcomingWorkdays(roster: DutyPerson[], fromYmd: string, count = 20, overrides: DutyOverrides = {}, epochs?: DutyEpoch[]) {
  const rows: { ymd: string; label: string; person: DutyPerson | null }[] = [];
  let ymd = mondayOfYmd(fromYmd);
  while (rows.length < count) {
    if (isWorkday(ymd)) {
      rows.push({ ymd, label: fmtDayShort(ymd), person: pickByWorkday(roster, ymd, overrides, epochs) });
    }
    ymd = addDaysYmd(ymd, 1);
  }
  return rows;
}

export function upcomingCleanDays(roster: DutyPerson[], fromYmd: string, count = 16, overrides: DutyOverrides = {}, epochs?: DutyEpoch[]) {
  const rows: { ymd: string; label: string; people: DutyPerson[] }[] = [];
  let ymd = mondayOfYmd(fromYmd);
  while (rows.length < count) {
    if (isCleanDay(ymd)) {
      rows.push({ ymd, label: fmtDayShort(ymd), people: pickCleanPair(roster, ymd, overrides, epochs) });
    }
    ymd = addDaysYmd(ymd, 1);
  }
  return rows;
}

export async function tickDuty() {
  const ymd = officeYmd();
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
  if (settings?.lastDutyYmd === ymd) return;
  const now = new Date();
  const dow = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Omsk", weekday: "short" }).format(now);
  if (dow === "Sat" || dow === "Sun" || !isOfficeWorkday(ymd)) {
    await prisma.appSettings.update({ where: { id: "default" }, data: { lastDutyYmd: ymd } });
    return;
  }
  const cur = await dutyForWeek(ymd);
  async function mayDutyNotice(userId: string) {
    const u = await prisma.user.findUnique({
      where: { id: userId },
      select: { login: true, lastName: true, firstName: true, role: { select: { code: true } } },
    });
    if (!u) return false;
    return attendanceNoticeAllowed(
      { login: u.login, lastName: u.lastName, firstName: u.firstName, roleCode: u.role.code },
      ymd,
      "bell",
    );
  }
  if (cur.trash && (await mayDutyNotice(cur.trash.id))) {
    await notify({
      userId: cur.trash.id,
      title: "Вынос мусора",
      body: `Сегодня (${fmtDayShort(ymd)}) ${DUTY.trash.line}.`,
      link: "/duty",
      urgency: "info",
    });
  }
  for (const p of cur.clean) {
    if (!(await mayDutyNotice(p.id))) continue;
    const other = cur.clean
      .filter((x) => x.id !== p.id)
      .map((x) => x.name)
      .join(", ");
    await notify({
      userId: p.id,
      title: "Уборка",
      body: other
        ? `Сегодня (${fmtDayShort(ymd)}) ${DUTY.clean.line}, вместе с ${other}.`
        : `Сегодня (${fmtDayShort(ymd)}) ${DUTY.clean.line}.`,
      link: "/duty",
      urgency: "info",
    });
  }
  await prisma.appSettings.update({ where: { id: "default" }, data: { lastDutyYmd: ymd } });
}
