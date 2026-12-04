import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { userCan } from "@/lib/types";
import { audit, auditRequestIp } from "@/lib/audit";
import { addYmd, officeYmd } from "@/lib/dates";
import { isPipeDept } from "@/lib/pipe-board";
import { awayMap, loadPipeDay, loadPipeWeek, planActor } from "@/lib/pipe-day-server";
import { onTeamChanged, saveMonthPlan } from "@/lib/pipe-month-server";
import { isMonthKey, monthOfYmd, monthPlanError, PIPE_MONTH_MAX_MIN } from "@/lib/pipe-month";
import {
  PIPE_DAY_COMMENT_MAX,
  PIPE_DAY_PROJECT_NAME_MAX,
  canAddPipeDayMember,
  canClose,
  canFact,
  canManageDayplanOnly,
  canManagePlanners,
  canPlan,
  canView,
  fmtMinutes,
  isYmd,
  parseHm,
  parseMinutes,
} from "@/lib/pipe-day";

function bad(msg: string, status = 400) {
  return NextResponse.json({ error: msg }, { status });
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !userCan(session.user, "prod.view")) return bad("Нет права", 403);
  const sp = req.nextUrl.searchParams;
  const dept = sp.get("dept");
  const actor = await planActor(session.user);
  if (dept && (!isPipeDept(dept) || !canView(actor, dept))) return bad("Нет доступа к отделу", 403);
  if (sp.get("span") === "week") {
    const data = await loadPipeWeek(session.user, dept, sp.get("date"));
    return data ? NextResponse.json(data) : bad("Нет доступных отделов", 403);
  }
  const data = await loadPipeDay(session.user, dept, sp.get("date"));
  return data ? NextResponse.json(data) : bad("Нет доступных отделов", 403);
}

async function activeUser(id: string) {
  if (!id) return null;
  return prisma.user.findFirst({
    where: { id, deletedAt: null, status: "active" },
    select: { id: true, status: true, department: { select: { name: true } } },
  });
}

function rejectIfCannotJoinTeam(pipeDept: string, u: { status: string; department: { name: string } | null; deletedAt?: Date | string | null } | null) {
  if (!u) return "Сотрудник не найден или уволен";
  if (!canAddPipeDayMember({ pipeDept, status: u.status, departmentName: u.department?.name, deletedAt: u.deletedAt })) {
    return "В команду можно добавить только активного сотрудника";
  }
  return null;
}

function ymdOk(ymd: unknown, today: string): ymd is string {
  return isYmd(ymd) && ymd >= addYmd(today, -366) && ymd <= addYmd(today, 92);
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !userCan(session.user, "prod.view")) return bad("Нет права", 403);
  const user = session.user;
  const actor = await planActor(user);
  const ip = auditRequestIp(req);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad("Пустой запрос");
  const action = String(body.action || "");
  const today = officeYmd();
  // Флаг prod.dayplan_only: действия только в отделе флага (в т.ч. назначение планировщиков по roles.manage).
  if (user.dayplanOnly && body.dept !== undefined && String(body.dept) !== user.dayplanOnly) {
    return bad("В «Производстве» вам доступен только «План дня» своего отдела", 403);
  }
  const log = (act: string, entity: string, entityId: string, details: Record<string, unknown>) =>
    audit({ userId: user.id, action: `pipeday.${act}`, entity, entityId, details: JSON.stringify(details), ip });

  async function projectFor(id: unknown) {
    const p = await prisma.pipeDayProject.findUnique({ where: { id: String(id || "") } });
    return p;
  }

  try {
    // ---------- проекты отдела ----------
    if (action === "addProject") {
      const dept = String(body.dept || "");
      if (!isPipeDept(dept)) return bad("Нет отдела");
      if (!canPlan(actor, dept)) return bad("Нет права планировать в этом отделе", 403);
      const name = String(body.name || "").trim().slice(0, PIPE_DAY_PROJECT_NAME_MAX);
      if (!name) return bad("Название проекта пустое");
      const dup = await prisma.pipeDayProject.findFirst({ where: { dept, name, archivedAt: null } });
      if (dup) return bad("Такой проект уже есть");
      const count = await prisma.pipeDayProject.count({ where: { dept } });
      const row = await prisma.pipeDayProject.create({ data: { dept, name, createdById: user.id, sortOrder: count } });
      await log("project.add", "PipeDayProject", row.id, { dept, name });
      return NextResponse.json({ id: row.id });
    }
    if (action === "renameProject" || action === "archiveProject" || action === "restoreProject") {
      const p = await projectFor(body.projectId);
      if (!p) return bad("Проект не найден", 404);
      if (!canPlan(actor, p.dept)) return bad("Нет права планировать в этом отделе", 403);
      if (action === "renameProject") {
        const name = String(body.name || "").trim().slice(0, PIPE_DAY_PROJECT_NAME_MAX);
        if (!name) return bad("Название проекта пустое");
        await prisma.pipeDayProject.update({ where: { id: p.id }, data: { name } });
        await log("project.rename", "PipeDayProject", p.id, { dept: p.dept, from: p.name, to: name });
      } else {
        const archivedAt = action === "archiveProject" ? new Date() : null;
        await prisma.pipeDayProject.update({ where: { id: p.id }, data: { archivedAt } });
        await log(action === "archiveProject" ? "project.archive" : "project.restore", "PipeDayProject", p.id, { dept: p.dept, name: p.name });
      }
      return NextResponse.json({ ok: true });
    }
    if (action === "addMember" || action === "removeMember") {
      const p = await projectFor(body.projectId);
      if (!p) return bad("Проект не найден", 404);
      if (!canPlan(actor, p.dept)) return bad("Нет права планировать в этом отделе", 403);
      const uid = String(body.userId || "");
      if (action === "addMember") {
        const u = await activeUser(uid);
        const deny = rejectIfCannotJoinTeam(p.dept, u);
        if (deny) return bad(deny);
        const n = await prisma.pipeDayMember.count({ where: { projectId: p.id } });
        await prisma.pipeDayMember.upsert({
          where: { projectId_userId: { projectId: p.id, userId: uid } },
          create: { projectId: p.id, userId: uid, sortOrder: n },
          update: {},
        });
      } else {
        await prisma.pipeDayMember.deleteMany({ where: { projectId: p.id, userId: uid } });
      }
      await log(action === "addMember" ? "member.add" : "member.remove", "PipeDayProject", p.id, { dept: p.dept, userId: uid });
      await onTeamChanged({ actor, actorId: user.id, projectId: p.id, today });
      return NextResponse.json({ ok: true });
    }

    // ---------- план ----------
    if (action === "setPlan") {
      const p = await projectFor(body.projectId);
      if (!p || p.archivedAt) return bad("Проект не найден", 404);
      if (!canPlan(actor, p.dept)) return bad("Нет права ставить план", 403);
      const ymd = body.ymd;
      if (!ymdOk(ymd, today)) return bad("Неверная дата");
      const uid = String(body.userId || "");
      const u = await activeUser(uid);
      if (!u) return bad("Сотрудник не найден или уволен");
      const already = await prisma.pipeDayMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: uid } } })
        || await prisma.pipeDayEntry.findFirst({ where: { projectId: p.id, userId: uid }, select: { id: true } });
      if (!already) {
        const deny = rejectIfCannotJoinTeam(p.dept, u);
        if (deny) return bad(deny);
      }
      const parsed = parseMinutes(body.value);
      if (!parsed.ok) return bad(parsed.error);
      const planMin = parsed.minutes ?? 0;
      const prev = await prisma.pipeDayEntry.findUnique({ where: { projectId_userId_ymd: { projectId: p.id, userId: uid, ymd } } });
      await prisma.pipeDayMember.upsert({
        where: { projectId_userId: { projectId: p.id, userId: uid } },
        create: { projectId: p.id, userId: uid },
        update: {},
      });
      const row = await prisma.pipeDayEntry.upsert({
        where: { projectId_userId_ymd: { projectId: p.id, userId: uid, ymd } },
        create: { projectId: p.id, userId: uid, ymd, planMin, planById: user.id, planAt: new Date() },
        update: { planMin, planById: user.id, planAt: new Date() },
      });
      await log("plan.set", "PipeDayEntry", row.id, { dept: p.dept, project: p.name, userId: uid, ymd, from: prev?.planMin ?? null, to: planMin });
      return NextResponse.json({ ok: true, planMin });
    }
    if (action === "applyAll") {
      const p = await projectFor(body.projectId);
      if (!p || p.archivedAt) return bad("Проект не найден", 404);
      if (!canPlan(actor, p.dept)) return bad("Нет права ставить план", 403);
      const ymd = body.ymd;
      if (!ymdOk(ymd, today)) return bad("Неверная дата");
      const parsed = parseMinutes(body.value);
      if (!parsed.ok) return bad(parsed.error);
      const planMin = parsed.minutes ?? 0;
      const members = await prisma.pipeDayMember.findMany({
        where: { projectId: p.id, user: { deletedAt: null, status: "active" } },
        select: { userId: true },
      });
      const away = await awayMap(members.map((m) => m.userId), ymd, ymd);
      const targets = members.map((m) => m.userId).filter((uid) => !away(uid, ymd));
      for (const uid of targets) {
        await prisma.pipeDayEntry.upsert({
          where: { projectId_userId_ymd: { projectId: p.id, userId: uid, ymd } },
          create: { projectId: p.id, userId: uid, ymd, planMin, planById: user.id, planAt: new Date() },
          update: { planMin, planById: user.id, planAt: new Date() },
        });
      }
      await log("plan.applyAll", "PipeDayProject", p.id, { dept: p.dept, project: p.name, ymd, to: planMin, users: targets, skippedAway: members.length - targets.length });
      return NextResponse.json({ ok: true, count: targets.length, skipped: members.length - targets.length });
    }
    if (action === "copyPrev") {
      const dept = String(body.dept || "");
      if (!isPipeDept(dept)) return bad("Нет отдела");
      if (!canPlan(actor, dept)) return bad("Нет права ставить план", 403);
      const ymd = body.ymd;
      if (!ymdOk(ymd, today)) return bad("Неверная дата");
      const prev = await prisma.pipeDayEntry.findFirst({
        where: { ymd: { lt: ymd, gte: addYmd(ymd, -31) }, planMin: { gt: 0 }, project: { dept, archivedAt: null } },
        orderBy: { ymd: "desc" },
        select: { ymd: true },
      });
      if (!prev) return bad("За последний месяц нет дня с планом");
      const src = await prisma.pipeDayEntry.findMany({
        where: { ymd: prev.ymd, planMin: { gt: 0 }, project: { dept, archivedAt: null }, user: { deletedAt: null, status: "active" } },
      });
      const cur = await prisma.pipeDayEntry.findMany({ where: { ymd, projectId: { in: src.map((s) => s.projectId) } } });
      const away = await awayMap([...new Set(src.map((s) => s.userId))], ymd, ymd);
      let copied = 0;
      let kept = 0;
      let skippedAway = 0;
      for (const s of src) {
        const have = cur.find((c) => c.projectId === s.projectId && c.userId === s.userId);
        if (have && have.planMin > 0) {
          kept += 1;
          continue;
        }
        if (away(s.userId, ymd)) {
          skippedAway += 1;
          continue;
        }
        await prisma.pipeDayEntry.upsert({
          where: { projectId_userId_ymd: { projectId: s.projectId, userId: s.userId, ymd } },
          create: { projectId: s.projectId, userId: s.userId, ymd, planMin: s.planMin, planById: user.id, planAt: new Date() },
          update: { planMin: s.planMin, planById: user.id, planAt: new Date() },
        });
        copied += 1;
      }
      await log("plan.copyPrev", "PipeDaySettings", dept, { dept, from: prev.ymd, to: ymd, copied, kept, skippedAway });
      return NextResponse.json({ ok: true, from: prev.ymd, copied, kept, skippedAway });
    }

    // ---------- факт и комментарий ----------
    if (action === "setFact") {
      const p = await projectFor(body.projectId);
      if (!p || p.archivedAt) return bad("Проект не найден", 404);
      const ymd = body.ymd;
      if (!ymdOk(ymd, today)) return bad("Неверная дата");
      const uid = String(body.userId || user.id);
      const entry = await prisma.pipeDayEntry.findUnique({ where: { projectId_userId_ymd: { projectId: p.id, userId: uid, ymd } } });
      const member = Boolean(entry) || Boolean(await prisma.pipeDayMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: uid } } }));
      if (!canFact(actor, { dept: p.dept, targetUserId: uid, ymd, today, member })) {
        if (ymd > today) return bad("Факт за будущий день вносить нельзя", 403);
        if (uid !== user.id) return bad("Факт можно вносить только себе", 403);
        if (ymd !== today) return bad("Задним числом факт правят только планировщик и суперадмин", 403);
        return bad("Вы не состоите в этом проекте", 403);
      }
      if (!(await activeUser(uid))) return bad("Сотрудник не найден или уволен");
      const data: { factMin?: number | null; comment?: string; factById?: string; factAt?: Date } = {};
      if ("value" in body) {
        const parsed = parseMinutes(body.value);
        if (!parsed.ok) return bad(parsed.error);
        data.factMin = parsed.minutes;
        data.factById = user.id;
        data.factAt = new Date();
      }
      if ("comment" in body) {
        data.comment = String(body.comment ?? "").trim().slice(0, PIPE_DAY_COMMENT_MAX);
      }
      if (!Object.keys(data).length) return bad("Нечего сохранять");
      const row = await prisma.pipeDayEntry.upsert({
        where: { projectId_userId_ymd: { projectId: p.id, userId: uid, ymd } },
        create: { projectId: p.id, userId: uid, ymd, planMin: 0, ...data },
        update: data,
      });
      await log("fact.set", "PipeDayEntry", row.id, {
        dept: p.dept,
        project: p.name,
        userId: uid,
        ymd,
        ...("factMin" in data ? { factFrom: entry?.factMin ?? null, factTo: data.factMin ?? null, fact: fmtMinutes(data.factMin) } : {}),
        ...("comment" in data ? { commentFrom: entry?.comment ?? "", commentTo: data.comment } : {}),
        self: uid === user.id,
      });
      return NextResponse.json({ ok: true, factMin: row.factMin, comment: row.comment });
    }
    if (action === "closeDay" || action === "reopenDay") {
      const dept = String(body.dept || "");
      if (!isPipeDept(dept)) return bad("Нет отдела");
      const ymd = body.ymd;
      if (!ymdOk(ymd, today)) return bad("Неверная дата");
      const uid = String(body.userId || user.id);
      if (!canClose(actor, { dept, targetUserId: uid, ymd, today })) {
        return bad(uid !== user.id ? "Закрыть день можно только себе" : "Закрыть прошедший день может только планировщик", 403);
      }
      if (action === "closeDay") {
        await prisma.pipeDayClose.upsert({
          where: { dept_userId_ymd: { dept, userId: uid, ymd } },
          create: { dept, userId: uid, ymd, closedById: user.id },
          update: {},
        });
      } else {
        await prisma.pipeDayClose.deleteMany({ where: { dept, userId: uid, ymd } });
      }
      await log(action === "closeDay" ? "day.close" : "day.reopen", "PipeDayClose", `${dept}:${uid}:${ymd}`, { dept, userId: uid, ymd });
      return NextResponse.json({ ok: true });
    }

    // ---------- настройки отдела ----------
    if (action === "setDayEnd") {
      const dept = String(body.dept || "");
      if (!isPipeDept(dept)) return bad("Нет отдела");
      if (!canPlan(actor, dept)) return bad("Нет права", 403);
      const min = parseHm(String(body.value || ""));
      if (min === null || min < 12 * 60 || min > 23 * 60 + 59) return bad("Конец дня — ЧЧ:ММ от 12:00 до 23:59");
      const prev = await prisma.pipeDaySettings.findUnique({ where: { dept } });
      await prisma.pipeDaySettings.upsert({
        where: { dept },
        create: { dept, dayEndMin: min, updatedById: user.id },
        update: { dayEndMin: min, updatedById: user.id },
      });
      await log("settings.dayEnd", "PipeDaySettings", dept, { dept, from: prev?.dayEndMin ?? null, to: min });
      return NextResponse.json({ ok: true });
    }
    if (action === "addPlanner" || action === "removePlanner") {
      const dept = String(body.dept || "");
      if (!isPipeDept(dept)) return bad("Нет отдела");
      if (!canManagePlanners(actor)) return bad("Назначать планировщиков может суперадмин или «Роли и уровни доступа»", 403);
      const uid = String(body.userId || "");
      if (action === "addPlanner") {
        if (!(await activeUser(uid))) return bad("Сотрудник не найден или уволен");
        await prisma.pipeDayPlanner.upsert({
          where: { dept_userId: { dept, userId: uid } },
          create: { dept, userId: uid, createdById: user.id },
          update: {},
        });
      } else {
        await prisma.pipeDayPlanner.deleteMany({ where: { dept, userId: uid } });
      }
      await log(action === "addPlanner" ? "planner.add" : "planner.remove", "PipeDayPlanner", `${dept}:${uid}`, { dept, userId: uid });
      return NextResponse.json({ ok: true });
    }
    if (action === "setDayplanOnly") {
      // Флаг prod.dayplan_only (только «План дня» в «Производстве») — включает/выключает суперадмин.
      const dept = String(body.dept || "");
      if (!isPipeDept(dept)) return bad("Нет отдела");
      if (!canManageDayplanOnly(actor)) return bad("Режим «только План дня» включает суперадмин", 403);
      const uid = String(body.userId || "");
      const on = body.on === true;
      const target = await prisma.user.findFirst({
        where: { id: uid, deletedAt: null, status: "active" },
        select: { id: true, role: { select: { code: true } } },
      });
      if (!target) return bad("Сотрудник не найден или уволен");
      if (on && target.role.code === "superadmin") return bad("Суперадмину режим не нужен: он его игнорирует");
      const prev = await prisma.prodDayplanOnly.findUnique({ where: { userId: uid } });
      if (on) {
        await prisma.prodDayplanOnly.upsert({
          where: { userId: uid },
          create: { userId: uid, dept, createdById: user.id },
          update: { dept, createdById: user.id },
        });
      } else {
        if (!prev) return NextResponse.json({ ok: true });
        await prisma.prodDayplanOnly.delete({ where: { userId: uid } });
      }
      await audit({
        userId: user.id,
        action: on ? "prod.dayplan_only.on" : "prod.dayplan_only.off",
        entity: "ProdDayplanOnly",
        entityId: uid,
        details: JSON.stringify({ userId: uid, dept: on ? dept : prev?.dept ?? dept, from: prev?.dept ?? null }),
        ip,
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "setMonthPlan" || action === "recalcMonthPlan") {
      const p = await projectFor(body.projectId);
      if (!p || p.archivedAt) return bad("Проект не найден", 404);
      const deny = monthPlanError(actor, p.dept);
      if (deny) return bad(deny, 403);
      const month = isMonthKey(String(body.month || "")) ? String(body.month) : monthOfYmd(today);
      let totalMinutes: number;
      if (action === "recalcMonthPlan") {
        const cur = await prisma.pipeMonthPlan.findUnique({ where: { projectId_month: { projectId: p.id, month } } });
        if (!cur) return bad("Сначала задайте объём месяца");
        totalMinutes = cur.totalMinutes;
      } else {
        const parsed = parseMinutes(body.value ?? body.totalMinutes, PIPE_MONTH_MAX_MIN);
        if (!parsed.ok) return bad(parsed.error);
        if (parsed.minutes === null) return bad("Задайте объём месяца");
        totalMinutes = parsed.minutes;
      }
      let shares: { userId: string; minutes: number; manual: boolean }[] | undefined;
      if (action === "setMonthPlan" && Array.isArray(body.shares)) {
        shares = (body.shares as { userId?: unknown; minutes?: unknown; manual?: unknown }[]).map((s) => ({
          userId: String(s.userId || ""),
          minutes: Number(s.minutes) || 0,
          manual: Boolean(s.manual),
        })).filter((s) => s.userId);
      }
      const res = await saveMonthPlan({ actor, actorId: user.id, projectId: p.id, month, totalMinutes, shares, today });
      if ("error" in res) return bad(res.error, res.status);
      await log(action === "recalcMonthPlan" ? "month.recalc" : "month.set", "PipeMonthPlan", p.id, { dept: p.dept, month, totalMinutes, leftover: res.leftover });
      return NextResponse.json({ ok: true, leftover: res.leftover });
    }
    return bad("Неизвестное действие");

  } catch (e) {
    console.error("pipeday", action, e instanceof Error ? e.message : e);
    return bad("Не удалось сохранить", 500);
  }
}
