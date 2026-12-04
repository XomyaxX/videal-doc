import { prisma } from "./prisma";
import { fullName, shortName } from "./names";
import { officeYmd } from "./dates";
import { refreshHolidays, isOfficeWorkday } from "./holidays";
import { awayMap, planActor } from "./pipe-day-server";
import type { SessionUser } from "./types";
import { canPlan, canPlanRoles, canView, isSuperadmin } from "./pipe-day";
import { isPipeDept, isPipeManager, rolePlanDepts, PIPE_DEPT_LABEL, PIPE_DEPTS, type PipeDept } from "./pipe-board";
import {
  PIPE_ROLE_LABEL,
  ROLE_NAME_SLOTS,
  ROLE_UNIT,
  canCloseRoleMonth,
  canConfirmRoleFact,
  canSubmitRoleFact,
  canUnlockRoleMonth,
  conceptMonthPlan,
  directorPoolShares,
  effectiveEndsOn,
  isAnnulledPeriod,
  roleNameSlotLabel,
  fmtRoleQty,
  isPipeRole,
  isRoleNameSlotKey,
  monthPct,
  nameSlotState,
  officeWorkdaysInMonth,
  parseNameMap,
  promptMonthPlan,
  roleTone,
  type DirectorMode,
  type DirectorPool,
  type FactStatus,
  type PipeRole,
  type PromptPoolPart,
  type RoleGroupView,
  type RoleNameMap,
  type RoleNorm,
  type RoleRow,
  type RolePlanPayload,
  type RoleAuditItem,
} from "./pipe-roles";
import { dismissedFromYmd, isMonthKey, monthEnd, monthOfYmd, monthStart } from "./pipe-month";

export type { RoleRow, RoleNormView, RoleAuditItem, RolePlanPayload } from "./pipe-roles";

function displayName(a: { stubName: string; user: { lastName: string; firstName: string; middleName: string } | null }) {
  if (a.user) return fullName(a.user);
  return a.stubName || "Без имени";
}
function displayShort(a: { stubName: string; user: { lastName: string; firstName: string; middleName: string } | null }) {
  if (a.user) return shortName(a.user);
  return a.stubName || "Без имени";
}

function toNorms(rows: { role: string; amount: number; period: string; effectiveFrom: string }[]): RoleNorm[] {
  return rows.filter((r) => isPipeRole(r.role)).map((r) => ({
    role: r.role as PipeRole,
    amount: r.amount,
    period: r.period as RoleNorm["period"],
    effectiveFrom: r.effectiveFrom,
  }));
}

/**
 * Доступ к плану по ролям отдела пайплайна. Не зависит от HR-отдела.
 * Лид/планировщик/руководство — как раньше. Сотрудник — только при активном PipeRoleAssign в этом dept:
 * открытая или будущая роль (ещё не закрыта) даёт доступ к отделу; роль, уже закончившаяся, — только к месяцам,
 * которые пересекают её период (чтобы видеть свой прошлый план). Членства в плане дня недостаточно.
 */
export async function canAccessRolePlan(user: SessionUser, actor: Awaited<ReturnType<typeof planActor>>, dept: string, ymd?: string | null): Promise<boolean> {
  // Уволенный (User.deletedAt или не active) в систему не входит и план по ролям не открывает, даже при будущей роли.
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { deletedAt: true, status: true } });
  if (!row || row.deletedAt || row.status !== "active") return false;
  if (rolePlanDepts(user, actor.plannerDepts).includes(dept as PipeDept)) return true;
  // Право планирования отдела (pipeline.plan при доступе к отделу плана дня) — как минимум просмотр.
  if (isPipeDept(dept) && canPlan(actor, dept)) return true;
  const today = officeYmd();
  const when = ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : today;
  const month = monthOfYmd(when);
  const from = monthStart(month);
  const to = monthEnd(month);
  const assigns = await prisma.pipeRoleAssign.findMany({ where: { dept, userId: user.id }, select: { startsOn: true, endsOn: true } });
  return assigns.filter((a) => !isAnnulledPeriod(a.startsOn, a.endsOn)).some((a) => {
    const openOrFuture = !a.endsOn || a.endsOn >= today || a.startsOn > today;
    if (openOrFuture) return true;
    return a.startsOn <= to && (a.endsOn as string) >= from;
  });
}

/**
 * Отдел плана по ролям: запрошенный dept, если к нему есть доступ (в т.ч. по активной/будущей PipeRoleAssign).
 * Никогда не подменяет запрошенный отдел другим (N-01: не уводить maksarg в mult).
 * Если dept не передан — по умолчанию отдел активной/будущей роли (при наличии maksarg — он).
 */
export async function resolveRolePlanDept(user: SessionUser, actor: Awaited<ReturnType<typeof planActor>>, raw?: string | null, ymd?: string | null): Promise<PipeDept | null> {
  if (raw) {
    if (!isPipeDept(raw)) return null;
    return (await canAccessRolePlan(user, actor, raw, ymd)) ? raw : null;
  }
  const today = officeYmd();
  const assigns = await prisma.pipeRoleAssign.findMany({ where: { userId: user.id }, select: { dept: true, startsOn: true, endsOn: true } });
  const roleDepts = PIPE_DEPTS.filter((d) =>
    assigns.some((a) => a.dept === d && !isAnnulledPeriod(a.startsOn, a.endsOn) && (!a.endsOn || a.endsOn >= today || a.startsOn > today)),
  );
  const preferred = roleDepts.includes("maksarg") ? (["maksarg", ...roleDepts.filter((d) => d !== "maksarg")] as PipeDept[]) : roleDepts;
  for (const d of preferred) {
    if (await canAccessRolePlan(user, actor, d, ymd)) return d;
  }
  for (const d of PIPE_DEPTS) {
    if (await canAccessRolePlan(user, actor, d, ymd)) return d;
  }
  return null;
}

/** Отделы для переключателя на экране плана: план дня (canView) плюс отделы, открытые планом по ролям. Доску не меняет. */
export async function rolePlanViewDepts(user: SessionUser, actor: Awaited<ReturnType<typeof planActor>>, ymd?: string | null): Promise<{ code: PipeDept; label: string }[]> {
  const out: PipeDept[] = [];
  for (const d of PIPE_DEPTS) {
    if (canView(actor, d) || (await canAccessRolePlan(user, actor, d, ymd))) out.push(d);
  }
  return out.map((d) => ({ code: d, label: PIPE_DEPT_LABEL[d] }));
}

/** Лид/планировщик отдела/админ видит всех; сотрудник — свои строки и итоги групп (без чужих строк, отсутствий и журнала). */
export function rolePlanFullView(user: SessionUser, actor: Awaited<ReturnType<typeof planActor>>, dept: string) {
  return isSuperadmin(actor) || isPipeManager(user) || canPlanRoles(actor, dept);
}

export async function loadPipeRoles(user: SessionUser, rawDept?: string | null, rawYmd?: string | null, opts: { full?: boolean } = {}): Promise<RolePlanPayload | null> {
  const actor = await planActor(user);
  const today = officeYmd();
  const ymd = rawYmd && /^\d{4}-\d{2}-\d{2}$/.test(rawYmd) ? rawYmd : today;
  // Не resolveDept: он молча подменяет недоступный requested dept первым canView (N-01: maksarg → mult).
  const dept = await resolveRolePlanDept(user, actor, rawDept, ymd);
  if (!dept) return null;
  await refreshHolidays();
  const fullView = Boolean(opts.full) || rolePlanFullView(user, actor, dept);
  const month = monthOfYmd(ymd);
  if (!isMonthKey(month)) return null;

  const [assigns, normRows, settings, facts, lock, auditRows] = await Promise.all([
    prisma.pipeRoleAssign.findMany({
      where: { dept },
      orderBy: [{ role: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
      include: { user: { select: { id: true, lastName: true, firstName: true, middleName: true, status: true, deletedAt: true } } },
    }),
    prisma.pipeRoleNorm.findMany({ where: { dept }, orderBy: { effectiveFrom: "asc" } }),
    prisma.pipeRoleSettings.findUnique({ where: { dept } }),
    prisma.pipeRoleFact.findMany({
      where: { dept, ymd: { gte: monthStart(month), lte: monthEnd(month) } },
    }),
    prisma.pipeMonthLock.findUnique({ where: { dept_month: { dept, month } } }),
    prisma.auditLog.findMany({
      where: { OR: [{ entity: { startsWith: "PipeRole" } }, { entity: "PipeMonthLock" }], details: { contains: dept } },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { user: { select: { lastName: true, firstName: true, middleName: true } } },
    }),
  ]);

  const locked = Boolean(lock && !lock.unlockedAt);
  const snapshot = locked && lock?.snapshotJson ? safeJson(lock.snapshotJson) : null;
  const directorMode = (settings?.directorMode === "assigned" ? "assigned" : "shared") as DirectorMode;
  const directorPool = (settings?.directorPool === "split" ? "split" : "shared") as DirectorPool;
  const directorFactEnabled = Boolean(settings?.directorFactEnabled);
  const nameMap: RoleNameMap = parseNameMap(settings?.nameMapJson);
  const norms = toNorms(normRows);
  const officeWorkdays = officeWorkdaysInMonth(month, isOfficeWorkday);
  const mappedIds = ROLE_NAME_SLOTS.map((s) => nameSlotState(nameMap, s.key)).flatMap((st) => (st.status === "assigned" ? [st.userId] : []));
  const userIds = [...new Set([...assigns.map((a) => a.userId).filter(Boolean) as string[], ...mappedIds])];
  const away = await awayMap(userIds, monthStart(month), monthEnd(month));
  const extraUsers = mappedIds.length
    ? await prisma.user.findMany({
        where: { id: { in: mappedIds } },
        select: { id: true, lastName: true, firstName: true, middleName: true, status: true, deletedAt: true },
      })
    : [];
  const userById = new Map(extraUsers.map((u) => [u.id, u]));

  const links = await prisma.pipeRoleLink.findMany({ where: { dept }, orderBy: [{ startsOn: "asc" }, { createdAt: "asc" }] });

  const factsByAssign = new Map<string, typeof facts>();
  for (const f of facts) {
    const list = factsByAssign.get(f.assignId) || [];
    list.push(f);
    factsByAssign.set(f.assignId, list);
  }

  function awayYmds(userId: string | null) {
    if (!userId) return [];
    return officeWorkdays.filter((d) => {
      const k = away(userId, d);
      return k === "leave" || k === "suspended";
    });
  }
  function awayLabel(userId: string | null) {
    if (!userId) return null;
    const days = officeWorkdays.filter((d) => away(userId, d) === "leave" || away(userId, d) === "suspended");
    if (!days.length) return null;
    const kind = away(userId, days[0]);
    const label = kind === "suspended" ? "отстранение" : "больничный / отпуск";
    const fmt = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}`;
    if (days.length === 1) return `${label} ${fmt(days[0])}`;
    return `${label} ${fmt(days[0])}–${fmt(days[days.length - 1])}`;
  }

  function resolveSlot(a: (typeof assigns)[number]) {
    const slotKey = isRoleNameSlotKey(a.stubKey) ? a.stubKey : undefined;
    // Закрытая строка слота (человека заменили с даты) — история: свой сотрудник и период, карта имён к ней не относится.
    if (slotKey && a.endsOn) {
      return { slotKey, unassigned: false, userId: a.userId, user: a.user, startsOn: a.startsOn, pendingCrm: false };
    }
    const mapped = slotKey ? nameSlotState(nameMap, slotKey) : null;
    const unassigned = Boolean(slotKey && mapped && mapped.status === "unassigned");
    const userId = mapped && mapped.status === "assigned" ? mapped.userId : unassigned ? null : a.userId;
    const user = (userId && (a.user?.id === userId ? a.user : userById.get(userId))) || (unassigned ? null : a.user);
    const startsOn = (mapped && mapped.status === "assigned" && mapped.startsOn) || a.startsOn;
    const pendingCrm = !userId && !slotKey && Boolean(a.stubKey);
    return { slotKey, unassigned, userId, user, startsOn, pendingCrm };
  }

  const promptParts: (PromptPoolPart & { name: string; pendingQty: number })[] = [];
  const promptPartsDay: PromptPoolPart[] = [];
  const monthFirst = monthStart(month);
  const monthLast = monthEnd(month);
  const computed = assigns.flatMap((a) => {
    const role = a.role as PipeRole;
    const resolved = resolveSlot(a);
    // Увольнение — как в плане месяца: по User.deletedAt (Омск), день увольнения и позже не считаются.
    const dismissed = dismissedFromYmd((resolved.user as { deletedAt?: Date | string | null } | null)?.deletedAt);
    const endsEff = effectiveEndsOn(a.endsOn, dismissed);
    if (endsEff && endsEff < monthFirst) return []; // назначение закончилось до этого месяца
    const list = factsByAssign.get(a.id) || [];
    // Увольнение/снятие до начала роли: конец раньше начала — назначение не состоялось (без перевёрнутого периода).
    if (isAnnulledPeriod(resolved.startsOn, endsEff) && list.length === 0) return [];
    const confirmed = list.filter((f) => f.status === "confirmed").reduce((s, f) => s + f.quantity, 0);
    const pending = list.filter((f) => f.status === "submitted").reduce((s, f) => s + f.quantity, 0);
    const pendingDay = list.filter((f) => f.status === "submitted" && f.ymd === ymd).reduce((s, f) => s + f.quantity, 0);
    const anyFact = list.length > 0;
    const factTotal = anyFact ? confirmed + pending : null;
    const factConfirmed = confirmed;
    let plan = 0;
    let perDay: Record<string, number> = {};
    let hint: string | null = null;
    if (snapshot && snapshot.plans && snapshot.plans[a.id] != null) {
      plan = Number(snapshot.plans[a.id]) || 0;
      hint = snapshot.hints?.[a.id] || null;
    } else if (role === "prompt_director" && resolved.userId && !resolved.unassigned) {
      const p = promptMonthPlan({
        month,
        startsOn: resolved.startsOn,
        endsOn: endsEff,
        norms,
        officeWorkdays,
        awayYmds: awayYmds(resolved.userId),
      });
      plan = p.planSeconds;
      perDay = p.perDay;
    } else if (role === "concept_artist" && resolved.userId && !resolved.unassigned) {
      const p = conceptMonthPlan({
        month,
        startsOn: resolved.startsOn,
        endsOn: endsEff,
        norms,
        officeWorkdays,
        awayYmds: awayYmds(resolved.userId),
      });
      plan = p.planPictures;
      perDay = p.perDay;
    }
    if (role === "prompt_director" && !resolved.unassigned && !resolved.pendingCrm) {
      promptParts.push({
        assignId: a.id,
        name: displayShort({ stubName: a.stubName, user: resolved.user }),
        confirmedQty: factConfirmed,
        pendingQty: pending,
        startsOn: resolved.startsOn,
        endsOn: endsEff,
      });
      const dayFacts = list.filter((f) => f.ymd === ymd);
      promptPartsDay.push({
        assignId: a.id,
        confirmedQty: dayFacts.filter((f) => f.status === "confirmed").reduce((s, f) => s + f.quantity, 0),
        startsOn: resolved.startsOn,
        endsOn: endsEff,
      });
    }
    return [{ a, role, list, confirmed, pending, pendingDay, factTotal, plan, perDay, hint, resolved, endsEff }];
  });

  // Пул режиссёров — по датам: доля факта ПР за день идёт режиссёрам, чьё назначение покрывает этот день (см. directorPoolShares).
  const liveDirectors = computed.filter((c) => c.role === "director" && c.resolved.userId && !c.resolved.unassigned && !c.resolved.pendingCrm && c.resolved.startsOn <= monthLast);
  const directorPeriods = liveDirectors.map((c) => ({ id: c.a.id, startsOn: c.resolved.startsOn, endsOn: c.endsEff }));
  const linkPeriods = links.map((l) => ({ directorId: l.directorAssignId, promptId: l.promptAssignId, startsOn: l.startsOn, endsOn: l.endsOn }));
  const monthShares = directorPoolShares({ mode: directorMode, pool: directorPool, officeWorkdays, directors: directorPeriods, parts: promptParts, links: linkPeriods });
  const dayShares = directorPoolShares({ mode: directorMode, pool: directorPool, officeWorkdays: [ymd], directors: directorPeriods, parts: promptPartsDay, links: linkPeriods });
  /** Ориентир «возможный объём» для режиссёра: сумма планов ПР его пула (общий пул — все ПР). На % не влияет. */
  function possibleQtyFor(assignId: string): number {
    const mineIds = directorMode === "assigned"
      ? new Set(links.filter((l) => l.directorAssignId === assignId).map((l) => l.promptAssignId))
      : null;
    return computed
      .filter((c) => c.role === "prompt_director" && c.resolved.userId && !c.resolved.unassigned && !c.resolved.pendingCrm && c.resolved.startsOn <= monthLast && (!mineIds || mineIds.has(c.a.id)))
      .reduce((sum, c) => sum + c.plan, 0);
  }
  function directorHint(assignId: string, plan: number) {
    const mineIds = directorMode === "assigned"
      ? new Set(links.filter((l) => l.directorAssignId === assignId).map((l) => l.promptAssignId))
      : null;
    const mine = promptParts.filter((pp) => !mineIds || mineIds.has(pp.assignId));
    const pool = mine.reduce((s, pp) => s + pp.confirmedQty, 0);
    const named = mine.filter((pp) => pp.confirmedQty > 0);
    const title = monthTitleRu(month);
    let base: string;
    if (!named.length) base = `План режиссёра — подтверждённый факт промт-режиссёров за ${title}. Пока подтверждённого факта нет, план 0:00.`;
    else if (fullView) base = `Подтверждённый факт промт-режиссёров за ${title}: ${named.map((pp) => `${pp.name} ${fmtRoleQty("director", pp.confirmedQty)}`).join(" + ")}${named.length > 1 ? ` = ${fmtRoleQty("director", pool)}` : ""}.`;
    else base = `Подтверждённый факт промт-режиссёров за ${title}: ${fmtRoleQty("director", pool)}.`;
    const modeHint = directorMode === "assigned"
      ? "Только факт закреплённых за режиссёром ПР, в дни действия закрепления."
      : directorPool === "split"
        ? `Факт каждого дня делится поровну между режиссёрами, работавшими в этот день: этому ${fmtRoleQty("director", plan)}.`
        : "Общий пул: каждый режиссёр получает факт ПР за дни своего назначения.";
    const n = officeWorkdays.length;
    const present = monthShares.presentDays[assignId] ?? n;
    const datesHint = present < n ? ` В роли ${present} из ${n} раб. дн. месяца — доля по датам.` : "";
    const pending = mine.reduce((s, pp) => s + pp.pendingQty, 0);
    return `${base} ${modeHint}${datesHint}${pending > 0 ? ` Ещё не подтверждено: ${fmtRoleQty("director", pending)}.` : ""}`;
  }
  const rows: RoleRow[] = computed.map((c) => {
    const { a, role, list, confirmed, pending, pendingDay, factTotal, perDay, resolved, endsEff } = c;
    let { plan, hint } = c;
    let dayPool = 0;
    let monthPool = 0;
    let dayPoolLabel = "";
    let monthPoolLabel = "";
    let possibleQty: number | undefined;
    let possibleLabel: string | undefined;
    if (role === "director" && resolved.userId && !resolved.unassigned) {
      possibleQty = possibleQtyFor(a.id);
      possibleLabel = fmtRoleQty("director", possibleQty);
      if (!(snapshot && snapshot.plans && snapshot.plans[a.id] != null)) {
        plan = monthShares.shares[a.id] ?? 0;
        hint = directorHint(a.id, plan);
      }
      dayPool = dayShares.shares[a.id] ?? 0;
      monthPool = plan;
      dayPoolLabel = fmtRoleQty("director", dayPool);
      monthPoolLabel = fmtRoleQty("director", monthPool);
    }
    if (a.stubKey && !hint) {
      hint = null;
    }
    const todayFact = list.find((f) => f.ymd === ymd) || null;
    const planner = canPlanRoles(actor, dept);
    const row: RoleRow = {
      assignId: a.id,
      role,
      roleLabel: PIPE_ROLE_LABEL[role],
      userId: resolved.userId,
      name: displayName({ stubName: (resolved.slotKey && roleNameSlotLabel(resolved.slotKey)) || a.stubName, user: resolved.user }),
      shortName: displayShort({ stubName: (resolved.slotKey && roleNameSlotLabel(resolved.slotKey)) || a.stubName, user: resolved.user }),
      pendingCrm: resolved.pendingCrm,
      unassigned: resolved.unassigned,
      slotKey: resolved.slotKey,
      clarify: false,
      startsOn: resolved.startsOn,
      endsOn: endsEff,
      note: a.note,
      plan,
      // Основной факт — подтверждённый (как в выгрузке для зарплат); неподтверждённое — отдельно (factPending).
      fact: factTotal === null ? null : confirmed,
      factConfirmed: confirmed,
      factPending: pending,
      factPendingDay: pendingDay,
      pct: monthPct(plan, confirmed),
      tone: roleTone(plan, factTotal === null ? null : confirmed, locked),
      unit: ROLE_UNIT[role],
      planLabel: resolved.unassigned || resolved.pendingCrm ? "—" : fmtRoleQty(role, plan),
      factLabel: resolved.unassigned || factTotal === null ? "—" : fmtRoleQty(role, confirmed),
      hint,
      awayLabel: awayLabel(resolved.userId),
      canSubmit: canSubmitRoleFact(actor, {
        dept,
        targetUserId: resolved.userId,
        pendingCrm: resolved.pendingCrm,
        unassigned: resolved.unassigned,
        role,
        directorFactEnabled,
        confirmed: Boolean(todayFact && todayFact.status === "confirmed"),
        locked,
        ymd,
        today,
      }),
      canConfirm: canConfirmRoleFact(actor, { dept, locked, pendingCrm: resolved.pendingCrm || resolved.unassigned }) && pending > 0,
      pendingDays: list
        .filter((f) => f.status === "submitted")
        .map((f) => ({ ymd: f.ymd, qty: f.quantity, qtyLabel: fmtRoleQty(role, f.quantity), comment: f.comment })),
      perDay,
      todayPlan: perDay[ymd] ?? 0,
      todayFact: todayFact ? todayFact.quantity : null,
      todayStatus: (todayFact?.status as FactStatus) || null,
      todayComment: todayFact?.comment || "",
      dayPool,
      monthPool,
      dayPoolLabel,
      monthPoolLabel,
      possibleQty,
      possibleLabel,
    };
    void planner;
    return row;
  });

  const computedGroups: RoleGroupView[] = (["prompt_director", "director", "concept_artist"] as PipeRole[]).map((role) => {
    const rs = rows.filter((r) => r.role === role);
    const unit = ROLE_UNIT[role];
    const live = rs.filter((r) => !r.pendingCrm && !r.unassigned);
    // общий пул режиссёров (shared/shared) в итог идёт один раз: факт ПР за дни, когда в отделе был хоть один режиссёр
    const plan = role === "director" && directorMode === "shared" && directorPool !== "split"
      ? (snapshot ? Math.max(0, ...live.map((r) => r.plan)) : monthShares.distributed)
      : live.reduce((s, r) => s + r.plan, 0);
    const any = live.some((r) => r.fact !== null);
    const fact = any ? live.reduce((s, r) => s + (r.fact || 0), 0) : null;
    const factPending = live.reduce((s, r) => s + (r.factPending || 0), 0);
    const factPendingDay = live.reduce((s, r) => s + (r.factPendingDay || 0), 0);
    const tone = roleTone(plan, fact, locked);
    return {
      role,
      label: PIPE_ROLE_LABEL[role],
      rows: rs,
      plan,
      fact,
      factPending,
      factPendingDay,
      pct: monthPct(plan, fact || 0),
      tone,
      unit,
      planLabel: fmtRoleQty(role, plan),
      factLabel: fact === null ? "—" : fmtRoleQty(role, fact),
    };
  });
  // Закрытый месяц не меняется ни от чего: состав строк, планы, факт и итоги — из снимка закрытия (v2).
  // Текущие данные дают только «сегодняшние» поля дня; права на правку в закрытом месяце всегда выкл.
  const snapGroups = locked && snapshot && Array.isArray(snapshot.groups) ? (snapshot.groups as RoleGroupView[]) : null;
  const groups: RoleGroupView[] = snapGroups
    ? snapGroups.map((g) => ({
        ...g,
        // снимок хранит только итог месяца; «за день» берём из текущих фактов этого дня
        factPendingDay: computedGroups.find((c) => c.role === g.role)?.factPendingDay ?? 0,
        rows: g.rows.map((r) => {
          const now = rows.find((x) => x.assignId === r.assignId);
          const todayFact = (factsByAssign.get(r.assignId) || []).find((f) => f.ymd === ymd) || null;
          return {
            ...r,
            canSubmit: false,
            canConfirm: false,
            todayPlan: r.perDay?.[ymd] ?? 0,
            todayFact: todayFact ? todayFact.quantity : null,
            todayStatus: (todayFact?.status as FactStatus) || null,
            todayComment: todayFact?.comment || "",
            dayPool: now?.dayPool ?? 0,
            dayPoolLabel: now?.dayPoolLabel ?? fmtRoleQty(r.role, 0),
          };
        }),
      }))
    : computedGroups;

  const pendingConfirm = (locked ? [] : rows).flatMap((r) =>
    r.pendingDays.map((d) => {
      const fact = (factsByAssign.get(r.assignId) || []).find((f) => f.ymd === d.ymd && f.status === "submitted");
      return {
        assignId: r.assignId,
        name: r.name,
        role: r.role,
        ymd: d.ymd,
        qtyLabel: d.qtyLabel,
        comment: d.comment,
        factId: fact?.id || "",
      };
    }),
  );

  const audit: RoleAuditItem[] = (fullView ? auditRows : []).map((row) => ({
    at: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    action: row.action,
    who: row.user ? shortName(row.user) : "система",
    details: row.details,
  }));

  let assignCandidates: { id: string; name: string }[] = [];
  if (canPlanRoles(actor, dept)) {
    const people = await prisma.user.findMany({
      where: { deletedAt: null, status: "active" },
      select: { id: true, lastName: true, firstName: true, middleName: true, status: true, deletedAt: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    });
    assignCandidates = people.map((u) => ({ id: u.id, name: fullName(u) }));
    for (const u of people) userById.set(u.id, u);
  }

  const snapMode = snapGroups && snapshot ? snapshot : null;
  const viewDepts = await rolePlanViewDepts(user, actor, ymd);
  const payload: RolePlanPayload = {
    dept,
    deptLabel: PIPE_DEPT_LABEL[dept] || dept,
    depts: viewDepts,
    month,
    ymd,
    today,
    locked,
    directorMode: (snapMode?.directorMode as DirectorMode) || directorMode,
    directorPool: (snapMode?.directorPool as DirectorPool) || directorPool,
    directorFactEnabled: snapMode && typeof snapMode.directorFactEnabled === "boolean" ? snapMode.directorFactEnabled : directorFactEnabled,
    nameMap: fullView ? nameMap : {},
    nameSlots: ROLE_NAME_SLOTS.map((s) => {
      const st = nameSlotState(nameMap, s.key);
      if (!fullView || st.status !== "assigned") return { key: s.key, label: s.label, userId: null, userName: null };
      const u = userById.get(st.userId) || assigns.find((a) => a.userId === st.userId)?.user;
      return { key: s.key, label: s.label, userId: st.userId, userName: u ? fullName(u) : st.userId };
    }),
    canPlan: canPlanRoles(actor, dept),
    canClose: canCloseRoleMonth(actor, { dept, locked }),
    canUnlock: canUnlockRoleMonth(actor, { locked }),
    groups,
    norms: normRows.filter((n) => isPipeRole(n.role)).map((n) => ({
      id: n.id,
      role: n.role as PipeRole,
      amount: n.amount,
      period: n.period as RoleNorm["period"],
      effectiveFrom: n.effectiveFrom,
      unit: n.unit,
    })),
    pendingConfirm,
    audit,
    me: user.id,
    assignCandidates,
    fullView,
    links: fullView ? links.map((l) => ({ id: l.id, directorAssignId: l.directorAssignId, promptAssignId: l.promptAssignId, startsOn: l.startsOn, endsOn: l.endsOn })) : [],
  };
  if (fullView) return payload;
  // Сотрудник: только свои строки, без чужих отсутствий, журнала и чужих подтверждений. План/факт/% групп — общие,
  // а «на подтверждении» (factPending/factPendingDay) — только по его собственным строкам; у чужих групп 0 и в HTML/RSC/API чужого итога нет.
  return {
    ...payload,
    groups: payload.groups.map((g) => ({ ...g, ...ownPendingTotals(g.rows, user.id), rows: g.rows.filter((r) => r.userId === user.id) })),
    pendingConfirm: payload.pendingConfirm.filter((pc) => payload.groups.some((g) => g.rows.some((r) => r.assignId === pc.assignId && r.userId === user.id))),
    assignCandidates: [],
  };
}

/** «На подтверждении» для не-fullView: сумма только по строкам самого пользователя (чужие роли и чужие строки той же роли — 0). */
export function ownPendingTotals(rows: ReadonlyArray<{ userId: string | null; factPending?: number; factPendingDay?: number }>, userId: string): { factPending: number; factPendingDay: number } {
  const own = rows.filter((r) => r.userId === userId);
  return {
    factPending: own.reduce((s, r) => s + (r.factPending || 0), 0),
    factPendingDay: own.reduce((s, r) => s + (r.factPendingDay || 0), 0),
  };
}

function monthTitleRu(month: string) {
  const [y, m] = month.split("-").map(Number);
  const name = ["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"][m - 1] || month;
  return `${name} ${y}`;
}

type RoleSnapshot = {
  v?: number;
  plans?: Record<string, number>;
  hints?: Record<string, string>;
  groups?: RoleGroupView[];
  directorMode?: string;
  directorPool?: string;
  directorFactEnabled?: boolean;
};
function safeJson(raw: string): RoleSnapshot | null {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return null;
  }
}

export function roleMonthSnapshot(payload: RolePlanPayload) {
  const plans: Record<string, number> = {};
  const hints: Record<string, string> = {};
  for (const g of payload.groups) {
    for (const r of g.rows) {
      plans[r.assignId] = r.plan;
      if (r.hint) hints[r.assignId] = r.hint;
    }
  }
  // v2: целиком строки и итоги групп — закрытый месяц показывается и выгружается только из снимка.
  const groups = payload.groups.map((g) => ({
    ...g,
    rows: g.rows.map((r) => ({ ...r, canSubmit: false, canConfirm: false, pendingDays: [] })),
  }));
  return { v: 2, month: payload.month, directorMode: payload.directorMode, directorPool: payload.directorPool, directorFactEnabled: payload.directorFactEnabled, nameMap: payload.nameMap, plans, hints, norms: payload.norms, groups };
}

export { monthTitleRu as roleMonthTitle };
