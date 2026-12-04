import { prisma } from "./prisma";
import { fullName, initials } from "./names";
import { addYmd, officeClock, officeWeekMonday, officeYmd } from "./dates";
import { refreshHolidays, holidayOn, isOfficeWorkday } from "./holidays";
import { loadMonthPlansForProjects } from "./pipe-month-server";
import { monthOfYmd, type MonthPlanView } from "./pipe-month";
import { suspensionsInRange, suspendedOn } from "./suspension";
import { LEAVE_TYPES, leaveCoversYmd } from "./presence";
import { defaultPipeDept, isPipeDept, userPipeDepts, PIPE_DEPT_LABEL, PIPE_DEPTS, type PipeDept } from "./pipe-board";
import type { SessionUser } from "./types";
import {
  AWAY_LABEL,
  PIPE_DAY_END_DEFAULT,
  canClose,
  canFact,
  canManagePlanners,
  canManageDayplanOnly,
  canPlan,
  canView,
  dayFinal,
  entryStatus,
  isYmd,
  totals,
  totalsTone,
  type AwayKind,
  type DayStatus,
  type DayTotals,
  type PlanActor,
} from "./pipe-day";

export async function planActor(user: SessionUser): Promise<PlanActor> {
  const rows = await prisma.pipeDayPlanner.findMany({ where: { userId: user.id }, select: { dept: true } });
  // Флаг prod.dayplan_only: виден и доступен только отдел флага (и для просмотра, и для планирования).
  const only = user.dayplanOnly || null;
  return {
    id: user.id,
    roleCode: user.roleCode,
    permissions: user.permissions,
    pipeDepts: only ? [only as PipeDept] : userPipeDepts(user),
    plannerDepts: rows.map((r) => r.dept).filter((d) => !only || d === only),
    readOnly: Boolean(user.suspension?.readOnly),
  };
}

export function resolveDept(user: SessionUser, actor: PlanActor, raw?: string | null): PipeDept | null {
  const allowed = PIPE_DEPTS.filter((d) => canView(actor, d));
  const want = raw || defaultPipeDept(user);
  if (isPipeDept(want) && allowed.includes(want)) return want;
  return allowed[0] || null;
}

export function resolveYmd(raw: string | null | undefined, today = officeYmd()) {
  if (!isYmd(raw)) return today;
  // разумное окно: год назад — 3 месяца вперёд
  if (raw < addYmd(today, -366) || raw > addYmd(today, 92)) return today;
  return raw;
}

export async function dayEndMin(dept: string) {
  const row = await prisma.pipeDaySettings.findUnique({ where: { dept } });
  return row?.dayEndMin ?? PIPE_DAY_END_DEFAULT;
}

type Person = { id: string; lastName: string; firstName: string; middleName: string; photoFileId: string };

/** Почему человек не работает в этот день (отстранение > отпуск/отгул > праздник > выходной). */
export async function awayMap(userIds: string[], from: string, to: string) {
  await refreshHolidays();
  const [susps, leaves] = await Promise.all([
    suspensionsInRange(from, to, userIds),
    prisma.hrRequest.findMany({
      where: { authorId: { in: userIds }, status: "accepted", type: { in: [...LEAVE_TYPES] } },
      select: { authorId: true, type: true, payloadJson: true },
    }),
  ]);
  return (userId: string, ymd: string): AwayKind => {
    if (suspendedOn(susps, userId, ymd)) return "suspended";
    if (leaves.some((l) => l.authorId === userId && l.type !== "remote" && leaveCoversYmd(l.type, l.payloadJson, ymd))) return "leave";
    if (holidayOn(ymd)?.dayOff) return "holiday";
    if (!isOfficeWorkday(ymd)) return "weekend";
    return null;
  };
}

export type DayRow = {
  userId: string;
  name: string;
  initials: string;
  photoFileId: string;
  planMin: number;
  factMin: number | null;
  comment: string;
  status: DayStatus;
  away: AwayKind;
  awayLabel: string;
  counted: boolean;
  closed: boolean;
  mine: boolean;
  canFact: boolean;
  member: boolean;
  factAt: string | null;
};

export type DayProject = {
  id: string;
  name: string;
  totals: DayTotals;
  tone: ReturnType<typeof totalsTone>;
  rows: DayRow[];
  monthPlan?: MonthPlanView;
};

export type DayPayload = {
  dept: PipeDept;
  deptLabel: string;
  depts: { code: PipeDept; label: string }[];
  ymd: string;
  today: string;
  month: string;
  nowMin: number;
  dayEndMin: number;
  dayKind: "work" | "holiday" | "weekend";
  dayTitle: string;
  final: boolean;
  canPlan: boolean;
  canManagePlanners: boolean;
  /** Включать/выключать флаг prod.dayplan_only — только суперадмин. */
  canManageDayplanOnly: boolean;
  /** У текущего пользователя флаг prod.dayplan_only. */
  dayplanOnlyMe: boolean;
  me: string;
  totals: DayTotals;
  tone: ReturnType<typeof totalsTone>;
  projects: DayProject[];
  archived: { id: string; name: string }[];
  my: { planMin: number; factMin: number | null; closed: boolean; canClose: boolean; member: boolean; status: DayStatus } | null;
  candidates: { id: string; name: string; dept: string }[];
  /** Кандидаты в команду проекта (для maksarg — только отдел «Программирование»). */
  memberCandidates: { id: string; name: string; dept: string }[];
  planners: { id: string; name: string }[];
  /** Люди с флагом prod.dayplan_only в этом отделе (только для суперадмина). */
  dayplanOnly: { id: string; name: string }[];
};

function personName(p: Person) {
  return fullName(p);
}

export async function loadPipeDay(user: SessionUser, rawDept?: string | null, rawYmd?: string | null): Promise<DayPayload | null> {
  const actor = await planActor(user);
  const dept = resolveDept(user, actor, rawDept);
  if (!dept) return null;
  const clock = officeClock();
  const today = clock.ymd;
  const ymd = resolveYmd(rawYmd, today);
  const endMin = await dayEndMin(dept);
  const planner = canPlan(actor, dept);

  const projects = await prisma.pipeDayProject.findMany({
    where: { dept },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: {
      members: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      entries: { where: { ymd } },
    },
  });
  const live = projects.filter((p) => !p.archivedAt);
  const userIds = new Set<string>();
  for (const p of live) {
    for (const m of p.members) userIds.add(m.userId);
    for (const e of p.entries) userIds.add(e.userId);
  }
  const people = await prisma.user.findMany({
    where: { id: { in: [...userIds] }, deletedAt: null, status: "active" },
    select: { id: true, lastName: true, firstName: true, middleName: true, photoFileId: true },
  });
  const byId = new Map(people.map((p) => [p.id, p]));
  const away = await awayMap([...byId.keys()], ymd, ymd);
  const closes = await prisma.pipeDayClose.findMany({ where: { dept, ymd }, select: { userId: true } });
  const closed = new Set(closes.map((c) => c.userId));
  const finalFor = (uid: string) => dayFinal({ ymd, today, nowMin: clock.minutes, dayEndMin: endMin, closed: closed.has(uid) });

  const outProjects: DayProject[] = live.map((p) => {
    const memberIds = new Set(p.members.map((m) => m.userId));
    const order = [...p.members.map((m) => m.userId), ...p.entries.map((e) => e.userId).filter((id) => !memberIds.has(id))];
    const rows: DayRow[] = [];
    for (const uid of [...new Set(order)]) {
      const person = byId.get(uid);
      if (!person) continue; // уволенные и удалённые в вид не попадают
      const e = p.entries.find((x) => x.userId === uid);
      const planMin = e?.planMin ?? 0;
      const factMin = e?.factMin ?? null;
      const comment = e?.comment ?? "";
      const aw = away(uid, ymd);
      const final = finalFor(uid);
      const member = memberIds.has(uid) || Boolean(e);
      rows.push({
        userId: uid,
        name: personName(person),
        initials: initials(person),
        photoFileId: person.photoFileId,
        planMin,
        factMin,
        comment,
        status: entryStatus({ planMin, factMin, comment, final }),
        away: aw,
        awayLabel: aw ? AWAY_LABEL[aw] : "",
        counted: planMin > 0,
        closed: closed.has(uid),
        mine: uid === user.id,
        canFact: canFact(actor, { dept, targetUserId: uid, ymd, today, member }),
        member: memberIds.has(uid),
        factAt: e?.factAt ? e.factAt.toISOString() : null,
      });
    }
    const t = totals(rows);
    const allFinal = rows.filter((r) => r.counted).every((r) => finalFor(r.userId));
    return { id: p.id, name: p.name, totals: t, tone: totalsTone(t, allFinal && rows.some((r) => r.counted)), rows };
  });

  const month = monthOfYmd(ymd);
  const monthMaps = await loadMonthPlansForProjects(outProjects.map((p) => p.id), month, today);
  for (const p of outProjects) {
    p.monthPlan = monthMaps.get(p.id) || {
      month,
      totalMinutes: 0,
      exists: false,
      shares: [],
      totals: totals([]),
      tone: "none",
      leftover: 0,
    };
  }

  const allRows = outProjects.flatMap((p) => p.rows);
  const t = totals(allRows);
  const counted = allRows.filter((r) => r.counted);
  const allFinal = counted.length > 0 && counted.every((r) => finalFor(r.userId));
  const mineRows = allRows.filter((r) => r.mine);
  let my: DayPayload["my"] = null;
  if (mineRows.length) {
    const planMin = mineRows.reduce((s, r) => s + r.planMin, 0);
    const anyFact = mineRows.some((r) => r.factMin !== null);
    const factMin = anyFact ? mineRows.reduce((s, r) => s + (r.factMin || 0), 0) : null;
    const comment = mineRows.map((r) => r.comment).join(" ").trim();
    my = {
      planMin,
      factMin,
      closed: closed.has(user.id),
      canClose: canClose(actor, { dept, targetUserId: user.id, ymd, today }),
      member: true,
      status: entryStatus({ planMin, factMin, comment, final: finalFor(user.id) }),
    };
  }

  let candidates: DayPayload["candidates"] = [];
  if (planner) {
    const all = await prisma.user.findMany({
      where: { deletedAt: null, status: "active" },
      select: { id: true, lastName: true, firstName: true, middleName: true, department: { select: { name: true } } },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    });
    candidates = all.map((u) => ({ id: u.id, name: fullName(u), dept: u.department?.name || "" }));
  }
  // В команду отдела пайплайна (включая maksarg) можно добавить любого активного.
  // Фильтр по кадровому отделу «Программирование» снят.
  const memberCandidates = candidates;
  let planners: DayPayload["planners"] = [];
  if (planner || canManagePlanners(actor)) {
    const rows = await prisma.pipeDayPlanner.findMany({
      where: { dept, user: { deletedAt: null, status: "active" } },
      include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true } } },
    });
    planners = rows.map((r) => ({ id: r.user.id, name: fullName(r.user) }));
  }
  let dayplanOnly: DayPayload["dayplanOnly"] = [];
  if (canManageDayplanOnly(actor)) {
    const rows = await prisma.prodDayplanOnly.findMany({
      where: { dept, user: { deletedAt: null, status: "active" } },
      include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true } } },
    });
    dayplanOnly = rows.map((r) => ({ id: r.user.id, name: fullName(r.user) })).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  const h = holidayOn(ymd);
  const dayKind: DayPayload["dayKind"] = h?.dayOff ? "holiday" : isOfficeWorkday(ymd) ? "work" : "weekend";
  return {
    dept,
    deptLabel: PIPE_DEPT_LABEL[dept],
    depts: PIPE_DEPTS.filter((d) => canView(actor, d)).map((d) => ({ code: d, label: PIPE_DEPT_LABEL[d] })),
    ymd,
    today,
    month,
    nowMin: clock.minutes,
    dayEndMin: endMin,
    dayKind,
    dayTitle: h?.dayOff ? h.title : dayKind === "weekend" ? "Выходной" : "",
    final: allFinal,
    canPlan: planner,
    canManagePlanners: canManagePlanners(actor),
    canManageDayplanOnly: canManageDayplanOnly(actor),
    dayplanOnlyMe: Boolean(user.dayplanOnly),
    me: user.id,
    totals: t,
    tone: totalsTone(t, allFinal),
    projects: outProjects,
    archived: planner ? projects.filter((p) => p.archivedAt).map((p) => ({ id: p.id, name: p.name })) : [],
    my,
    candidates,
    memberCandidates,
    planners,
    dayplanOnly,
  };
}

export type WeekCell = { ymd: string; planMin: number; factMin: number | null; pct: number | null; status: DayStatus; away: AwayKind };
export type WeekPayload = {
  dept: PipeDept;
  from: string;
  days: { ymd: string; kind: "work" | "holiday" | "weekend"; title: string; pct: number | null; planMin: number; factMin: number }[];
  rows: { userId: string; name: string; initials: string; photoFileId: string; cells: WeekCell[]; planMin: number; factMin: number; pct: number | null; coverPct: number | null }[];
  totals: DayTotals;
};

/** Недельная сводка: сотрудник × дни (пн–вс; выходные показываются, только если в них есть план или факт). */
export async function loadPipeWeek(user: SessionUser, rawDept?: string | null, rawYmd?: string | null): Promise<WeekPayload | null> {
  const actor = await planActor(user);
  const dept = resolveDept(user, actor, rawDept);
  if (!dept) return null;
  const clock = officeClock();
  const today = clock.ymd;
  const from = officeWeekMonday(resolveYmd(rawYmd, today));
  const all = Array.from({ length: 7 }, (_, i) => addYmd(from, i));
  const to = all[6];
  const endMin = await dayEndMin(dept);
  const projects = await prisma.pipeDayProject.findMany({
    where: { dept, archivedAt: null },
    include: { members: true, entries: { where: { ymd: { gte: from, lte: to } } } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const ids = new Set<string>();
  for (const p of projects) {
    for (const m of p.members) ids.add(m.userId);
    for (const e of p.entries) ids.add(e.userId);
  }
  const people = await prisma.user.findMany({
    where: { id: { in: [...ids] }, deletedAt: null, status: "active" },
    select: { id: true, lastName: true, firstName: true, middleName: true, photoFileId: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  const away = await awayMap(people.map((p) => p.id), from, to);
  const closes = await prisma.pipeDayClose.findMany({ where: { dept, ymd: { gte: from, lte: to } }, select: { userId: true, ymd: true } });
  const closed = new Set(closes.map((c) => `${c.userId}|${c.ymd}`));
  const entries = projects.flatMap((p) => p.entries);
  const dayKind = (d: string): "work" | "holiday" | "weekend" => (holidayOn(d)?.dayOff ? "holiday" : isOfficeWorkday(d) ? "work" : "weekend");
  const days = all.filter((d) => dayKind(d) === "work" || entries.some((e) => e.ymd === d && (e.planMin > 0 || e.factMin !== null)));
  const rows = people.map((p) => {
    const cells: WeekCell[] = days.map((d) => {
      const list = entries.filter((e) => e.userId === p.id && e.ymd === d);
      const planMin = list.reduce((s, e) => s + e.planMin, 0);
      const anyFact = list.some((e) => e.factMin !== null);
      const factMin = anyFact ? list.reduce((s, e) => s + (e.factMin || 0), 0) : null;
      const comment = list.map((e) => e.comment).join(" ").trim();
      const final = dayFinal({ ymd: d, today, nowMin: clock.minutes, dayEndMin: endMin, closed: closed.has(`${p.id}|${d}`) });
      const tt = totals([{ planMin, factMin }]);
      return { ymd: d, planMin, factMin, pct: tt.pct, status: entryStatus({ planMin, factMin, comment, final }), away: away(p.id, d) };
    });
    const tt = totals(cells);
    return {
      userId: p.id,
      name: fullName(p),
      initials: initials(p),
      photoFileId: p.photoFileId,
      cells,
      planMin: tt.planMin,
      factMin: tt.factMin,
      pct: tt.pct,
      coverPct: tt.coverPct,
    };
  });
  const dayTotals = days.map((d) => {
    const tt = totals(rows.map((r) => r.cells.find((c) => c.ymd === d)!).filter(Boolean));
    const h = holidayOn(d);
    return { ymd: d, kind: dayKind(d), title: h?.dayOff ? h.title : "", pct: tt.pct, planMin: tt.planMin, factMin: tt.factMin };
  });
  return { dept, from, days: dayTotals, rows, totals: totals(rows.flatMap((r) => r.cells)) };
}
