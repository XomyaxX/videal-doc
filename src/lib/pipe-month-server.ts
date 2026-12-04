import { prisma } from "@/lib/prisma";
import { fullName } from "@/lib/names";
import { suspensionsInRange } from "@/lib/suspension";
import { type PlanActor } from "@/lib/pipe-day";
import {
  allocateMonth,
  approvedVacationSpans,
  isAutoDayPlan,
  isMonthKey,
  monthEnd,
  monthOfYmd,
  monthPlanError,
  monthShareViews,
  monthStart,
  rebalanceShares,
  vacationLabel,
  PIPE_MONTH_VACATION_STATUS,
  PIPE_MONTH_VACATION_TYPES,
  type MonthPlanView,
  type MonthShareIn,
  type VacationSpan,
} from "@/lib/pipe-month";

async function projectOrNull(projectId: string) {
  return prisma.pipeDayProject.findUnique({ where: { id: projectId } });
}

function shareInputs(
  totalMinutes: number,
  existing: { userId: string; minutes: number; manual: boolean }[],
  teamIds: string[],
  requested?: MonthShareIn[],
) {
  if (requested) {
    const team = new Set(teamIds);
    const cleaned = requested.map((s) => ({
      userId: s.userId,
      minutes: Math.max(0, Math.round(s.minutes)),
      manual: Boolean(s.manual) || !team.has(s.userId),
    }));
    const sum = cleaned.reduce((s, x) => s + x.minutes, 0);
    if (sum !== totalMinutes) {
      return { error: `Сумма долей (${sum} мин) должна равняться объёму месяца (${totalMinutes} мин)` };
    }
    return rebalanceShares(totalMinutes, cleaned, teamIds);
  }
  return rebalanceShares(totalMinutes, existing, teamIds);
}


async function loadApprovedVacations(userIds: string[]): Promise<VacationSpan[]> {
  if (!userIds.length) return [];
  const rows = await prisma.hrRequest.findMany({
    where: {
      authorId: { in: userIds },
      status: PIPE_MONTH_VACATION_STATUS,
      type: { in: [...PIPE_MONTH_VACATION_TYPES] },
    },
    select: { authorId: true, type: true, status: true, payloadJson: true },
  });
  return approvedVacationSpans(
    rows.map((r) => ({ userId: r.authorId, type: r.type, status: r.status, payloadJson: r.payloadJson })),
  );
}

export async function loadMonthPlanView(projectId: string, month: string, today: string): Promise<MonthPlanView | null> {
  if (!isMonthKey(month)) return null;
  const project = await projectOrNull(projectId);
  if (!project) return null;
  const plan = await prisma.pipeMonthPlan.findUnique({
    where: { projectId_month: { projectId, month } },
    include: { shares: true },
  });
  const members = await prisma.pipeDayMember.findMany({
    where: { projectId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { userId: true },
  });
  const teamIds = members.map((m) => m.userId);
  const userIds = [...new Set([...teamIds, ...(plan?.shares.map((s) => s.userId) ?? [])])];
  const people = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, lastName: true, firstName: true, middleName: true },
      })
    : [];
  const nameOf = new Map(people.map((p) => [p.id, fullName(p)]));
  const from = monthStart(month);
  const to = monthEnd(month);
  const entries = await prisma.pipeDayEntry.findMany({
    where: { projectId, ymd: { gte: from, lte: to } },
    select: { userId: true, ymd: true, planMin: true, factMin: true, planAt: true },
  });
  const allocs = plan
    ? await prisma.pipeMonthAlloc.findMany({ where: { planId: plan.id } })
    : [];
  const vacations = await loadApprovedVacations(userIds);
  const factBy = new Map<string, { dayPlanMin: number; manualMin: number; autoMin: number; factMin: number | null; anyFact: boolean }>();
  for (const e of entries) {
    const cur = factBy.get(e.userId) || { dayPlanMin: 0, manualMin: 0, autoMin: 0, factMin: 0, anyFact: false };
    cur.dayPlanMin += e.planMin;
    const prev = allocs.find((a) => a.userId === e.userId && a.ymd === e.ymd);
    if (isAutoDayPlan({ userId: e.userId, ymd: e.ymd, planMin: e.planMin, planAt: e.planAt }, prev)) {
      cur.autoMin += e.planMin;
    } else {
      cur.manualMin += e.planMin;
    }
    if (e.factMin !== null && e.factMin !== undefined) {
      cur.factMin = (cur.anyFact ? cur.factMin || 0 : 0) + e.factMin;
      cur.anyFact = true;
    }
    factBy.set(e.userId, cur);
  }
  const toRow = (id: string, minutes: number, manual: boolean, inTeam: boolean) => {
    const agg = factBy.get(id);
    return {
      userId: id,
      name: nameOf.get(id) || id,
      minutes,
      manual,
      inTeam,
      factMin: agg?.anyFact ? agg.factMin ?? 0 : null,
      manualMin: agg?.manualMin ?? 0,
      autoMin: agg?.autoMin ?? 0,
      dayPlanMin: agg?.dayPlanMin ?? 0,
      vacationLabel: vacationLabel(vacations, id),
    };
  };
  const shareRows = plan
    ? plan.shares.map((s) => toRow(s.userId, s.minutes, s.manual, teamIds.includes(s.userId)))
    : teamIds.map((id) => toRow(id, 0, false, true));
  // keep team order, then hanging
  const order = [...teamIds, ...shareRows.map((s) => s.userId).filter((id) => !teamIds.includes(id))];
  const uniq: typeof shareRows = [];
  const seen = new Set<string>();
  for (const id of order) {
    if (seen.has(id)) continue;
    seen.add(id);
    const row = shareRows.find((s) => s.userId === id);
    if (row) uniq.push(row);
  }
  const final = today > monthEnd(month);
  const built = monthShareViews(uniq, final, plan?.totalMinutes ?? 0);
  const leftover = uniq.filter((s) => !s.inTeam && s.minutes > 0).reduce((s, x) => s + x.minutes, 0);
  return {
    month,
    totalMinutes: plan?.totalMinutes ?? 0,
    exists: Boolean(plan),
    shares: built.shares,
    totals: built.totals,
    tone: built.tone,
    leftover,
  };
}

export async function loadMonthPlansForProjects(projectIds: string[], month: string, today: string) {
  const out = new Map<string, MonthPlanView>();
  for (const id of projectIds) {
    const v = await loadMonthPlanView(id, month, today);
    if (v) out.set(id, v);
  }
  return out;
}

async function materialize(opts: {
  planId: string;
  projectId: string;
  month: string;
  today: string;
  actorId: string;
  shares: { userId: string; minutes: number }[];
}) {
  const { planId, projectId, month, today, actorId, shares } = opts;
  const userIds = shares.map((s) => s.userId);
  const people = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, deletedAt: true },
  });
  const deletedAt = new Map(people.map((p) => [p.id, p.deletedAt]));
  const suspensions = await suspensionsInRange(monthStart(month), monthEnd(month), userIds);
  const vacations = await loadApprovedVacations(userIds);
  const entries = await prisma.pipeDayEntry.findMany({
    where: { projectId, userId: { in: userIds }, ymd: { gte: monthStart(month), lte: monthEnd(month) } },
    select: { userId: true, ymd: true, planMin: true, planAt: true, factMin: true, comment: true, id: true },
  });
  const prevAllocs = await prisma.pipeMonthAlloc.findMany({ where: { planId } });
  const result = allocateMonth({
    month,
    today,
    shares: shares.map((s) => ({ userId: s.userId, minutes: s.minutes, deletedAt: deletedAt.get(s.userId) ?? null })),
    suspensions,
    vacations,
    entries,
    prevAllocs,
  });

  const newKey = new Set(result.allocs.map((a) => `${a.userId}:${a.ymd}`));
  const futureOld = prevAllocs.filter((a) => a.ymd >= today);

  await prisma.$transaction(async (tx) => {
    for (const old of futureOld) {
      if (newKey.has(`${old.userId}:${old.ymd}`)) continue;
      const e = entries.find((x) => x.userId === old.userId && x.ymd === old.ymd);
      if (e && e.planMin === old.minutes) {
        await tx.pipeDayEntry.update({
          where: { id: e.id },
          data: { planMin: 0, planById: actorId, planAt: new Date() },
        });
      }
    }
    await tx.pipeMonthAlloc.deleteMany({ where: { planId, ymd: { gte: today } } });
    if (result.allocs.length) {
      await tx.pipeMonthAlloc.createMany({
        data: result.allocs.map((a) => ({ planId, userId: a.userId, ymd: a.ymd, minutes: a.minutes })),
      });
    }
    for (const a of result.allocs) {
      const e = entries.find((x) => x.userId === a.userId && x.ymd === a.ymd);
      if (e) {
        await tx.pipeDayEntry.update({
          where: { id: e.id },
          data: { planMin: a.minutes, planById: actorId, planAt: new Date() },
        });
      } else {
        await tx.pipeDayEntry.create({
          data: {
            projectId,
            userId: a.userId,
            ymd: a.ymd,
            planMin: a.minutes,
            planById: actorId,
            planAt: new Date(),
          },
        });
      }
    }
    // keep frozen alloc rows (ymd < today) as they are — already not deleted
  });

  return result;
}

export async function saveMonthPlan(opts: {
  actor: PlanActor;
  actorId: string;
  projectId: string;
  month: string;
  totalMinutes: number;
  shares?: MonthShareIn[];
  today: string;
}): Promise<{ ok: true; leftover: number } | { error: string; status: number }> {
  const project = await projectOrNull(opts.projectId);
  if (!project || project.archivedAt) return { error: "Проект не найден", status: 404 };
  const deny = monthPlanError(opts.actor, project.dept);
  if (deny) return { error: deny, status: 403 };
  if (!isMonthKey(opts.month)) return { error: "Неверный месяц", status: 400 };
  if (!Number.isInteger(opts.totalMinutes) || opts.totalMinutes < 0) return { error: "Объём — целое число минут ≥ 0", status: 400 };

  const members = await prisma.pipeDayMember.findMany({
    where: { projectId: opts.projectId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { userId: true },
  });
  const teamIds = members.map((m) => m.userId);
  const existing = await prisma.pipeMonthPlan.findUnique({
    where: { projectId_month: { projectId: opts.projectId, month: opts.month } },
    include: { shares: true },
  });
  const split = shareInputs(
    opts.totalMinutes,
    existing?.shares.map((s) => ({ userId: s.userId, minutes: s.minutes, manual: s.manual })) ?? [],
    teamIds,
    opts.shares,
  );
  if ("error" in split) return { error: split.error, status: 400 };

  const plan = existing
    ? await prisma.pipeMonthPlan.update({
        where: { id: existing.id },
        data: { totalMinutes: opts.totalMinutes },
      })
    : await prisma.pipeMonthPlan.create({
        data: {
          projectId: opts.projectId,
          month: opts.month,
          totalMinutes: opts.totalMinutes,
          createdById: opts.actorId,
        },
      });

  await prisma.pipeMonthShare.deleteMany({ where: { planId: plan.id } });
  if (split.shares.length) {
    await prisma.pipeMonthShare.createMany({
      data: split.shares.map((s) => ({ planId: plan.id, userId: s.userId, minutes: s.minutes, manual: s.manual })),
    });
  }

  const applied = await materialize({
    planId: plan.id,
    projectId: opts.projectId,
    month: opts.month,
    today: opts.today,
    actorId: opts.actorId,
    shares: split.shares,
  });
  return { ok: true, leftover: applied.leftover + split.leftover };
}

/** После смены состава команды: пересчитать авто-доли, ручные сохранить, раскладка с сегодня. */
export async function onTeamChanged(opts: { actor: PlanActor; actorId: string; projectId: string; today: string }) {
  const plans = await prisma.pipeMonthPlan.findMany({ where: { projectId: opts.projectId } });
  for (const plan of plans) {
    const monthToday = monthOfYmd(opts.today);
    // прошлые месяцы не трогаем
    if (plan.month < monthToday) continue;
    const res = await saveMonthPlan({
      actor: opts.actor,
      actorId: opts.actorId,
      projectId: opts.projectId,
      month: plan.month,
      totalMinutes: plan.totalMinutes,
      today: opts.today,
    });
    if ("error" in res) console.error("pipe-month team sync", plan.month, res.error);
  }
}
