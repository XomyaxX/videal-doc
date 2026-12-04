/**
 * Действия плана по ролям (POST /api/prod/pipeline/roles) без HTTP: сессия приходит снаружи, ответ — {status, json}.
 * Так права, закрытие месяца и аудит проверяются тестами напрямую, а маршрут остаётся тонким.
 * Правка закрытого месяца запрещена на сервере (факт, подтверждение, повторное закрытие, нормы и назначения с датой внутри
 * закрытого месяца); снять закрытие может только админ, и это пишется в аудит (month.unlock).
 */
import { prisma } from "./prisma";
import { audit } from "./audit";
import { officeYmd } from "./dates";
import { isPipeDept } from "./pipe-board";
import { canPlanRoles, isYmd } from "./pipe-day";
import { planActor } from "./pipe-day-server";
import {
  canCloseRoleMonth,
  canConfirmRoleFact,
  canSubmitRoleFact,
  canUnlockRoleMonth,
  closeMonthError,
  isPipeRole,
  isRoleNameSlotKey,
  nameSlotState,
  parseNameMap,
  parseMinSec,
  parsePictures,
  PIPE_ROLE_LABEL,
  ROLE_UNIT,
  ymdInAssignPeriod,
  type PipeRole,
} from "./pipe-roles";
import { isMonthKey, monthOfYmd } from "./pipe-month";
import { isMonthLockedFor, saveDirectorLinks, saveRoleSettings } from "./pipe-roles-settings";
import { canAccessRolePlan, loadPipeRoles, roleMonthSnapshot } from "./pipe-roles-server";
import type { SessionUser } from "./types";

export type ActionResult = { status: number; json: unknown };

function fail(error: string, status = 400, extra: Record<string, unknown> = {}): ActionResult {
  return { status, json: { error, ...extra } };
}
function done(json: unknown): ActionResult {
  return { status: 200, json };
}

export async function runRoleAction(user: SessionUser, body: Record<string, unknown>, ip = ""): Promise<ActionResult> {
  const actor = await planActor(user);
  const action = String(body.action || "");
  const dept = String(body.dept || "maksarg");
  const today = officeYmd();
  const accessYmd = String(body.ymd || body.date || body.startsOn || body.effectiveFrom || today);
  // Доступ — canAccessRolePlan (роль/лид), не canView/userPipeDepts: иначе держатель роли с HR/доп. «Производство» получает 403 на maksarg (N-01).
  if (!isPipeDept(dept) || !(await canAccessRolePlan(user, actor, dept, accessYmd))) return fail("Нет доступа к отделу", 403);
  const log = (act: string, entity: string, entityId: string, details: unknown) =>
    audit({ userId: user.id, action: `piperole.${act}`, entity, entityId, details: JSON.stringify(details), ip });
  const lockOf = (month: string) => prisma.pipeMonthLock.findUnique({ where: { dept_month: { dept, month } } });

  if (action === "setFact") {
    const assignId = String(body.assignId || "");
    const ymd = String(body.ymd || "");
    if (!isYmd(ymd)) return fail("Неверная дата");
    const assign = await prisma.pipeRoleAssign.findFirst({ where: { id: assignId, dept } });
    if (!assign || !isPipeRole(assign.role)) return fail("Назначение не найдено", 404);
    const role = assign.role as PipeRole;
    const month = monthOfYmd(ymd);
    const lock = await lockOf(month);
    const locked = Boolean(lock && !lock.unlockedAt);
    const existing = await prisma.pipeRoleFact.findUnique({ where: { assignId_ymd: { assignId, ymd } } });
    const settings = await prisma.pipeRoleSettings.findUnique({ where: { dept } });
    const nameMap = parseNameMap(settings?.nameMapJson);
    const slotKey = isRoleNameSlotKey(assign.stubKey) ? assign.stubKey : undefined;
    // закрытая строка слота (история замены) — свой сотрудник; открытая следует карте имён
    const mapped = slotKey && !assign.endsOn ? nameSlotState(nameMap, slotKey) : null;
    const unassigned = Boolean(slotKey && mapped && mapped.status === "unassigned");
    const targetUserId = mapped && mapped.status === "assigned" ? mapped.userId : unassigned ? null : assign.userId;
    const pendingCrm = !targetUserId && !slotKey && Boolean(assign.stubKey);
    if (locked) return fail("Месяц закрыт: факт изменить нельзя (администратор может снять закрытие)", 403);
    if (!canSubmitRoleFact(actor, {
      dept,
      targetUserId,
      pendingCrm,
      unassigned,
      role,
      directorFactEnabled: Boolean(settings?.directorFactEnabled),
      confirmed: existing?.status === "confirmed",
      locked,
      ymd,
      today,
    })) return fail("Нельзя изменить факт", 403);
    const startsOn = mapped && mapped.status === "assigned" && mapped.startsOn ? mapped.startsOn : assign.startsOn;
    if (!ymdInAssignPeriod(startsOn, assign.endsOn, ymd)) return fail(`Дата вне периода назначения (${startsOn}${assign.endsOn ? ` – ${assign.endsOn}` : " и далее"})`, 400);
    const raw = body.value;
    const parsed = ROLE_UNIT[role] === "pictures" ? parsePictures(raw) : parseMinSec(raw);
    if (!parsed.ok) return fail(parsed.error);
    const qty = parsed.seconds;
    const was = existing ? { quantity: existing.quantity, status: existing.status } : null;
    if (qty === null) {
      if (existing) await prisma.pipeRoleFact.delete({ where: { id: existing.id } });
    } else {
      await prisma.pipeRoleFact.upsert({
        where: { assignId_ymd: { assignId, ymd } },
        create: {
          dept,
          assignId,
          userId: targetUserId,
          role,
          ymd,
          quantity: qty,
          unit: ROLE_UNIT[role],
          status: "submitted",
          comment: String(body.comment || "").slice(0, 500),
          submittedById: user.id,
        },
        update: {
          quantity: qty,
          userId: targetUserId,
          comment: String(body.comment || existing?.comment || "").slice(0, 500),
          status: "submitted",
          submittedById: user.id,
          submittedAt: new Date(),
          confirmedById: null,
          confirmedAt: null,
        },
      });
    }
    await log("fact.set", "PipeRoleFact", `${assignId}:${ymd}`, { dept, assignId, ymd, was, became: qty });
    return done(await loadPipeRoles(user, dept, ymd));
  }

  if (action === "confirmFact" || action === "rejectFact") {
    if (!canConfirmRoleFact(actor, { dept, locked: false })) return fail("Нет права подтверждать", 403);
    const fact = await prisma.pipeRoleFact.findFirst({ where: { id: String(body.factId || ""), dept } });
    if (!fact) return fail("Факт не найден", 404);
    const lock = await lockOf(monthOfYmd(fact.ymd));
    if (lock && !lock.unlockedAt) return fail("Месяц закрыт", 403);
    const was = fact.status;
    if (action === "confirmFact") {
      await prisma.pipeRoleFact.update({ where: { id: fact.id }, data: { status: "confirmed", confirmedById: user.id, confirmedAt: new Date() } });
    } else {
      await prisma.pipeRoleFact.update({ where: { id: fact.id }, data: { status: "submitted", confirmedById: null, confirmedAt: null } });
    }
    await log(action === "confirmFact" ? "fact.confirm" : "fact.reject", "PipeRoleFact", fact.id, { dept, was, became: action === "confirmFact" ? "confirmed" : "submitted", ymd: fact.ymd });
    return done(await loadPipeRoles(user, dept, fact.ymd));
  }

  if (action === "closeMonth") {
    const month = String(body.month || monthOfYmd(today));
    if (!isMonthKey(month)) return fail("Неверный месяц");
    if (!canCloseRoleMonth(actor, { dept, locked: false })) return fail("Нет права закрыть месяц", 403);
    const lock = await lockOf(month);
    if (lock && !lock.unlockedAt) return fail("Месяц уже закрыт: повторное закрытие перезаписало бы снимок. Снять закрытие может администратор.", 409);
    const payload = await loadPipeRoles(user, dept, `${month}-01`, { full: true });
    if (!payload) return fail("Нет данных");
    const pending = payload.pendingConfirm.map((p) => ({ name: p.name, ymd: p.ymd, qtyLabel: p.qtyLabel, roleLabel: PIPE_ROLE_LABEL[p.role] }));
    const deny = closeMonthError({ pending, confirmPending: Boolean(body.confirmPending) });
    if (deny) return fail(deny, 409, { pendingCount: pending.length, pending });
    const snap = JSON.stringify(roleMonthSnapshot(payload));
    await prisma.pipeMonthLock.upsert({
      where: { dept_month: { dept, month } },
      create: { dept, month, lockedById: user.id, snapshotJson: snap },
      update: { lockedAt: new Date(), lockedById: user.id, unlockedAt: null, unlockedById: null, snapshotJson: snap },
    });
    await log("month.close", "PipeMonthLock", `${dept}:${month}`, { dept, month, pendingCount: pending.length, confirmPending: Boolean(body.confirmPending) });
    return done(await loadPipeRoles(user, dept, payload.ymd));
  }

  if (action === "assignRole") {
    if (!canPlanRoles(actor, dept)) return fail("Нет права назначать роли", 403);
    const role = String(body.role || "");
    if (!isPipeRole(role)) return fail("Неизвестная роль");
    const userId = String(body.userId || "");
    const startsOn = String(body.startsOn || today);
    if (!isYmd(startsOn)) return fail("Укажите дату начала роли");
    if (await isMonthLockedFor(dept, startsOn)) return fail(`Месяц ${monthOfYmd(startsOn)} закрыт: назначение с ${startsOn} добавить нельзя`, 403);
    const person = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null, status: "active" },
      select: { id: true, positionId: true },
    });
    if (!person) return fail("Сотрудник не найден или уволен", 404);
    const created = await prisma.pipeRoleAssign.create({
      data: {
        dept,
        role,
        userId: person.id,
        startsOn,
        note: String(body.note || ""),
        sortOrder: await prisma.pipeRoleAssign.count({ where: { dept, role } }),
        createdById: user.id,
      },
    });
    await log("assign.add", "PipeRoleAssign", created.id, { dept, role, userId: person.id, startsOn, positionUnchanged: person.positionId });
    return done(await loadPipeRoles(user, dept, String(body.date || startsOn)));
  }

  if (action === "unlockMonth") {
    const month = String(body.month || monthOfYmd(today));
    if (!isMonthKey(month)) return fail("Неверный месяц");
    if (!canUnlockRoleMonth(actor, { locked: true })) return fail("Разблокировать месяц может только администратор", 403);
    const row = await lockOf(month);
    if (!row || row.unlockedAt) return fail("Месяц не закрыт", 400);
    await prisma.pipeMonthLock.update({ where: { dept_month: { dept, month } }, data: { unlockedAt: new Date(), unlockedById: user.id } });
    await log("month.unlock", "PipeMonthLock", `${dept}:${month}`, { dept, month });
    return done(await loadPipeRoles(user, dept, `${month}-01`));
  }

  if (action === "setNorm") {
    if (!canPlanRoles(actor, dept)) return fail("Нет права менять нормы", 403);
    const role = String(body.role || "");
    if (!isPipeRole(role)) return fail("Неизвестная роль");
    const effectiveFrom = String(body.effectiveFrom || "");
    if (!isYmd(effectiveFrom)) return fail("Укажите дату начала действия");
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 0) return fail("Неверная норма");
    if (await isMonthLockedFor(dept, effectiveFrom)) return fail(`Месяц ${monthOfYmd(effectiveFrom)} закрыт: норму с ${effectiveFrom} менять нельзя`, 403);
    const unit = ROLE_UNIT[role];
    const period = role === "concept_artist" ? "workday" : role === "director" ? "derived_prompt_fact" : "month";
    const created = await prisma.pipeRoleNorm.create({ data: { dept, role, unit, amount, period, effectiveFrom, createdById: user.id } });
    await log("norm.set", "PipeRoleNorm", created.id, { dept, role, amount, effectiveFrom, unit, period });
    return done(await loadPipeRoles(user, dept, String(body.date || effectiveFrom)));
  }

  if (action === "setDirectorMode" || action === "setRoleSettings") {
    if (!canPlanRoles(actor, dept)) return fail("Нет права менять настройки", 403);
    const input: Record<string, unknown> = {};
    for (const k of ["directorMode", "directorPool", "directorFactEnabled"] as const) if (body[k] !== undefined && body[k] !== null) input[k] = body[k];
    if (action === "setRoleSettings" && body.nameMap !== undefined) input.nameMap = body.nameMap;
    const result = await saveRoleSettings({ dept, actorId: user.id, today, input });
    if (!result.ok) return fail(result.error, result.status || 400);
    await log("settings.save", "PipeRoleSettings", dept, { dept, was: result.was, became: result.became, changes: result.changes });
    return done(await loadPipeRoles(user, dept, String(body.date || today)));
  }

  if (action === "setLinks") {
    if (!canPlanRoles(actor, dept)) return fail("Нет права менять закрепления", 403);
    const ids = Array.isArray(body.promptAssignIds) ? body.promptAssignIds.map(String) : [];
    const startsOn = String(body.startsOn || today);
    const r = await saveDirectorLinks({ dept, actorId: user.id, directorAssignId: String(body.directorAssignId || ""), promptAssignIds: ids, startsOn });
    if (!r.ok) return fail(r.error, r.status || 400);
    await log("links.save", "PipeRoleLink", String(body.directorAssignId || ""), { dept, directorAssignId: body.directorAssignId, promptAssignIds: ids, startsOn, changes: r.changes });
    return done(await loadPipeRoles(user, dept, String(body.date || startsOn)));
  }

  return fail("Неизвестное действие");
}
