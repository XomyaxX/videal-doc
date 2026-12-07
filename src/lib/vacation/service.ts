import { audit } from "@/lib/audit";
import { officeYmd } from "@/lib/dates";
import { fullName } from "@/lib/names";
import { prisma } from "@/lib/prisma";
import { suspendedUserIds } from "@/lib/suspension";
import type { SessionUser } from "@/lib/types";
import {
  canManageVacations,
  canReadSchedule,
  employeeMayEditStatus,
  preselectHired,
  redactViewForMember,
  SCHEDULE_TITLE_MAX,
  scheduleDeleteCheck,
  STATUS_FLOW,
} from "./access";
import { applyConfirmSoft } from "./agreed-early";
import { approvalDeadline, isYmd, scheduleEnd, yearStart } from "./dates";
import { matchEmployeeName, type MatchPerson } from "./match";
import { parseScheduleText, type ParsedRow } from "./parse";
import { proposeSchedule } from "./propose";
import {
  allowanceFromPrior,
  countsForYearLimit,
  extendsVacation,
  hardAndSoft,
  isPureRemoval,
  priorUsedInWorkingYear,
  validatePeriods,
} from "./rules";
import type {
  BlackoutDraft,
  Candidate,
  ConcurrencyMode,
  HolidayMark,
  ImportPreviewRow,
  PeriodDraft,
  PeriodSource,
  VacationStatus,
  VacationView,
  Violation,
} from "./types";
import { alreadyNotified, transitionMailKind } from "./notify-mail";
import { sendVacationTransitionMails } from "./send-transition";

export class VacationError extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const userPick = {
  id: true,
  lastName: true,
  firstName: true,
  middleName: true,
  hiredAt: true,
  personnelNumber: true,
  status: true,
  deletedAt: true,
  position: { select: { name: true } },
  department: { select: { name: true } },
} as const;

function hireYmdOf(value: Date | null | undefined): string | null {
  if (!value || Number.isNaN(value.getTime())) return null;
  return officeYmd(value);
}

function assertWriter(actor: SessionUser) {
  if (actor.suspension?.readOnly) throw new VacationError(403, "Вы отстранены, доступен только просмотр");
}

function assertManager(actor: SessionUser) {
  assertWriter(actor);
  if (!canManageVacations(actor)) throw new VacationError(403, "График ведёт администратор или кадровик");
}

function asMode(value: unknown): ConcurrencyMode {
  return value === "month_start" ? "month_start" : "simultaneous";
}

function asStatus(value: string): VacationStatus {
  if (value === "collecting" || value === "review" || value === "approved" || value === "draft") return value;
  return "draft";
}

function dumpPeriods(periods: PeriodDraft[]): string {
  return JSON.stringify(periods.map((p) => ({ start: p.startYmd, end: p.endYmd, agreed: Boolean(p.agreedEarly), source: p.source || "manual" })));
}

async function eligibleUsers(year: number) {
  const suspended = await suspendedUserIds();
  const users = await prisma.user.findMany({
    where: { deletedAt: null, status: "active" },
    select: userPick,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return users.filter((u) => !suspended.has(u.id)).map((u) => {
    const hireYmd = hireYmdOf(u.hiredAt);
    return {
      userId: u.id,
      name: fullName(u),
      position: u.position?.name || "",
      department: u.department?.name || "",
      personnelNumber: u.personnelNumber || "",
      hireYmd,
      preselect: preselectHired(hireYmd, year),
    };
  });
}

export async function listCandidates(year: number): Promise<Candidate[]> {
  const rows = await eligibleUsers(year);
  return rows.map((r) => ({ userId: r.userId, name: r.name, position: r.position, department: r.department, hireYmd: r.hireYmd, preselect: r.preselect }));
}

async function holidaysFor(year: number): Promise<HolidayMark[]> {
  const rows = await prisma.holiday.findMany({
    where: { deletedAt: null, ymd: { gte: `${year}-01-01`, lte: `${year + 1}-01-31` } },
    orderBy: { ymd: "asc" },
    select: { ymd: true, title: true, dayOff: true, kind: true },
  });
  return rows.map((r) => ({ ymd: r.ymd, title: r.title, dayOff: r.dayOff, kind: r.kind }));
}

function holidayWarning(year: number, holidays: HolidayMark[]): string | null {
  const off = holidays.filter((h) => extendsVacation(h) && h.ymd.startsWith(String(year)));
  if (off.length > 0) return null;
  return `В справочнике праздников нет нерабочих дней ${year} года. Пока их не добавят в «Праздники», отпуск не продлевается. Сокращённые дни и перенесённые выходные на длину не влияют.`;
}

async function loadView(actor: SessionUser, id: string): Promise<VacationView> {
  const row = await prisma.vacationSchedule.findFirst({
    where: { id, deletedAt: null },
    include: {
      members: { include: { user: { select: userPick } } },
      periods: { orderBy: [{ userId: "asc" }, { startYmd: "asc" }] },
      blackouts: { orderBy: { startYmd: "asc" } },
      changes: { orderBy: { createdAt: "desc" }, take: 40, include: { actor: { select: { lastName: true, firstName: true, middleName: true } } } },
    },
  });
  if (!row) throw new VacationError(404, "График не найден");
  const ids = row.members.map((m) => m.userId);
  if (!canReadSchedule(actor, ids)) throw new VacationError(403, "Этот график вам не доступен: вы не участник");
  const holidays = await holidaysFor(row.year);
  // Норма года: из других графиков берём только утверждённые и не удалённые (черновики друг у друга дни не вычитают).
  const others = ids.length
    ? (
        await prisma.vacationPeriod.findMany({
          where: { userId: { in: ids }, scheduleId: { not: row.id }, schedule: { status: "approved", deletedAt: null } },
          select: { userId: true, startYmd: true, endYmd: true, schedule: { select: { id: true, status: true, deletedAt: true } } },
        })
      ).filter((p) => countsForYearLimit(p.schedule, row.id))
    : [];
  const people = row.members
    .map((m) => {
      const hireYmd = hireYmdOf(m.user.hiredAt);
      const priorUsed = priorUsedInWorkingYear({
        hireYmd,
        scheduleYear: row.year,
        holidays,
        otherPeriods: others.filter((p) => p.userId === m.userId).map((p) => ({ userId: m.userId, startYmd: p.startYmd, endYmd: p.endYmd })),
      });
      return {
        userId: m.userId,
        name: fullName(m.user),
        position: m.user.position?.name || "",
        department: m.user.department?.name || "",
        personnelNumber: m.user.personnelNumber || "",
        lastName: m.user.lastName,
        firstName: m.user.firstName,
        middleName: m.user.middleName || "",
        hireYmd,
        allowance: allowanceFromPrior(priorUsed),
        priorUsed,
        status: m.user.status,
        deletedAt: m.user.deletedAt ? m.user.deletedAt.toISOString() : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const manager = canManageVacations(actor);
  const status = asStatus(row.status);
  const view: VacationView = {
    id: row.id,
    year: row.year,
    title: row.title,
    status,
    concurrencyMode: asMode(row.concurrencyMode),
    concurrencyLimit: row.concurrencyLimit,
    approvalDeadline: row.approvalDeadline,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    actorId: actor.id,
    meCanManage: manager && !actor.suspension?.readOnly,
    meCanExport: manager,
    meCanEditOwn: !actor.suspension?.readOnly && (manager || (employeeMayEditStatus(status) && ids.includes(actor.id))),
    people,
    periods: row.periods.map((p) => ({
      id: p.id,
      userId: p.userId,
      startYmd: p.startYmd,
      endYmd: p.endYmd,
      agreedEarly: p.agreedEarly,
      source: (p.source as PeriodSource) || "manual",
    })),
    blackouts: row.blackouts.map((b) => ({ id: b.id, title: b.title, reason: b.reason, startYmd: b.startYmd, endYmd: b.endYmd })),
    holidays,
    changes: row.changes.map((c) => ({
      id: c.id,
      actorName: fullName(c.actor),
      targetUserId: c.targetUserId,
      action: c.action,
      beforeJson: c.beforeJson,
      afterJson: c.afterJson,
      createdAt: c.createdAt.toISOString(),
    })),
    holidayWarning: holidayWarning(row.year, holidays),
  };
  return manager ? view : redactViewForMember(view, actor.id);
}

/** Кадровик видит все графики, рядовой — только те, где он участник. */
export async function listVacations(actor: SessionUser) {
  const rows = await prisma.vacationSchedule.findMany({
    where: canManageVacations(actor) ? { deletedAt: null } : { deletedAt: null, members: { some: { userId: actor.id } } },
    orderBy: [{ year: "desc" }, { createdAt: "desc" }],
    include: { _count: { select: { members: true, periods: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    year: r.year,
    title: r.title,
    status: asStatus(r.status),
    approvalDeadline: r.approvalDeadline,
    concurrencyMode: asMode(r.concurrencyMode),
    concurrencyLimit: r.concurrencyLimit,
    members: r._count.members,
    periods: r._count.periods,
  }));
}

export async function getVacation(actor: SessionUser, id: string) {
  return loadView(actor, id);
}

function cleanBlackouts(raw: unknown): BlackoutDraft[] {
  if (!Array.isArray(raw)) return [];
  const out: BlackoutDraft[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = String(row.title || "").trim();
    const reason = String(row.reason || "").trim();
    const startYmd = String(row.startYmd || "");
    const endYmd = String(row.endYmd || "");
    if (!title || !reason || !isYmd(startYmd) || !isYmd(endYmd) || startYmd > endYmd) {
      throw new VacationError(400, "У закрытого периода нужны название, причина и корректные даты");
    }
    out.push({ title, reason, startYmd, endYmd });
  }
  return out;
}

export async function createVacation(
  actor: SessionUser,
  body: {
    year?: number;
    userIds?: string[];
    concurrencyMode?: string;
    concurrencyLimit?: number;
    approvalDeadline?: string;
    blackouts?: unknown;
  },
  ip: string,
) {
  assertManager(actor);
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new VacationError(400, "Укажите год");
  const limit = Number(body.concurrencyLimit ?? 2);
  if (!Number.isInteger(limit) || limit < 1 || limit > 30) throw new VacationError(400, "Лимит от 1 до 30");
  const deadline = String(body.approvalDeadline || approvalDeadline(year));
  if (!isYmd(deadline)) throw new VacationError(400, "Дедлайн согласования");
  const wanted = [...new Set((body.userIds || []).map(String))];
  if (!wanted.length) throw new VacationError(400, "Выберите сотрудников");
  const allowed = new Map((await eligibleUsers(year)).map((u) => [u.userId, u]));
  const missing = wanted.filter((id) => !allowed.has(id));
  if (missing.length) throw new VacationError(400, "В график можно взять только работающих: уволенные и отстранённые не включаются");
  const blackouts = cleanBlackouts(body.blackouts);
  const mode = asMode(body.concurrencyMode);
  const title = `График отпусков на ${year} год`;
  const created = await prisma.vacationSchedule.create({
    data: {
      year,
      title,
      status: "draft",
      concurrencyMode: mode,
      concurrencyLimit: limit,
      approvalDeadline: deadline,
      createdById: actor.id,
      members: { create: wanted.map((userId) => ({ userId })) },
      blackouts: { create: blackouts.map((b) => ({ title: b.title, reason: b.reason, startYmd: b.startYmd, endYmd: b.endYmd })) },
      changes: {
        create: {
          actorId: actor.id,
          action: "create",
          afterJson: JSON.stringify({ year, mode, limit, deadline, userIds: wanted, blackouts }),
        },
      },
    },
  });
  await audit({ userId: actor.id, action: "vacation.create", entity: "VacationSchedule", entityId: created.id, details: title, ip });
  return loadView(actor, created.id);
}

export async function updateVacation(
  actor: SessionUser,
  id: string,
  body: {
    status?: string;
    title?: string;
    year?: number;
    concurrencyMode?: string;
    concurrencyLimit?: number;
    approvalDeadline?: string;
    userIds?: string[];
    blackouts?: unknown;
  },
  ip: string,
) {
  assertManager(actor);
  const current = await prisma.vacationSchedule.findFirst({
    where: { id, deletedAt: null },
    include: { members: true, blackouts: true, periods: { select: { startYmd: true, endYmd: true } } },
  });
  if (!current) throw new VacationError(404, "График не найден");
  const data: {
    status?: string;
    title?: string;
    year?: number;
    concurrencyMode?: string;
    concurrencyLimit?: number;
    approvalDeadline?: string;
    approvedAt?: Date | null;
    approvedById?: string;
    collectingNotifiedAt?: Date;
    approvedNotifiedAt?: Date;
  } = {};
  let mailKind: "collecting" | "approved" | null = null;
  let expectedStatus: string | null = null;
  if (body.year != null && Number(body.year) !== current.year) {
    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new VacationError(400, "Укажите год");
    const from = yearStart(year);
    const to = scheduleEnd(year);
    const outside = current.periods.filter((p) => p.startYmd < from || p.endYmd > to).length;
    if (outside) throw new VacationError(400, `${outside} ч. отпуска не попадают в ${year} год. Сначала перенесите или удалите их на ленте.`);
    const badBlackouts = current.blackouts.filter((b) => b.startYmd < from || b.endYmd > to).length;
    if (badBlackouts) throw new VacationError(400, `Закрытые периоды (${badBlackouts}) не попадают в ${year} год. Сначала уберите их.`);
    data.year = year;
    // Название по умолчанию следует за годом, своё название не трогаем.
    if (body.title === undefined && current.title === `График отпусков на ${current.year} год`) data.title = `График отпусков на ${year} год`;
  }
  if (body.title !== undefined) {
    const title = String(body.title ?? "").replace(/\s+/g, " ").trim();
    if (!title) throw new VacationError(400, "Укажите название графика");
    if (title.length > SCHEDULE_TITLE_MAX) throw new VacationError(400, `Название не длиннее ${SCHEDULE_TITLE_MAX} символов`);
    if (title !== current.title) data.title = title;
  }
  if (body.status) {
    const next = asStatus(String(body.status));
    const prev = asStatus(current.status);
    expectedStatus = prev;
    if (!STATUS_FLOW[prev].includes(next)) throw new VacationError(400, "Такой переход статуса не предусмотрен");
    data.status = next;
    if (next === "approved") {
      data.approvedAt = new Date();
      data.approvedById = actor.id;
    }
    if (prev === "approved" && next !== "approved") {
      data.approvedAt = null;
      data.approvedById = "";
    }
    // Письма только при реальном переходе кадровика; флаг в той же транзакции, повтор approved→review→approved не шлёт.
    const kind = transitionMailKind(prev, next);
    if (kind && !alreadyNotified(kind, current)) {
      mailKind = kind;
      if (kind === "collecting") data.collectingNotifiedAt = new Date();
      else data.approvedNotifiedAt = new Date();
    }
  }
  if (body.concurrencyMode) data.concurrencyMode = asMode(body.concurrencyMode);
  if (body.concurrencyLimit != null) {
    const limit = Number(body.concurrencyLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 30) throw new VacationError(400, "Лимит от 1 до 30");
    data.concurrencyLimit = limit;
  }
  if (body.approvalDeadline) {
    if (!isYmd(body.approvalDeadline)) throw new VacationError(400, "Дедлайн согласования");
    data.approvalDeadline = body.approvalDeadline;
  }
  const blackouts = body.blackouts === undefined ? null : cleanBlackouts(body.blackouts);
  let userIds: string[] | null = null;
  if (body.userIds) {
    userIds = [...new Set(body.userIds.map(String))];
    const allowed = new Set((await eligibleUsers(current.year)).map((u) => u.userId));
    const keep = new Set(current.members.map((m) => m.userId));
    for (const uid of userIds) {
      if (!allowed.has(uid) && !keep.has(uid)) throw new VacationError(400, "В график можно взять только работающих: уволенные и отстранённые не включаются");
    }
  }
  await prisma.$transaction(async (tx) => {
    if (expectedStatus != null) {
      const where: {
        id: string;
        deletedAt: null;
        status: string;
        collectingNotifiedAt?: null;
        approvedNotifiedAt?: null;
      } = { id, deletedAt: null, status: expectedStatus };
      if (mailKind === "collecting") where.collectingNotifiedAt = null;
      if (mailKind === "approved") where.approvedNotifiedAt = null;
      const claimed = await tx.vacationSchedule.updateMany({ where, data });
      if (claimed.count !== 1) throw new VacationError(409, "График уже изменили, обновите страницу");
    } else {
      await tx.vacationSchedule.update({ where: { id }, data });
    }
    if (userIds) {
      await tx.vacationMember.deleteMany({ where: { scheduleId: id, userId: { notIn: userIds } } });
      await tx.vacationPeriod.deleteMany({ where: { scheduleId: id, userId: { notIn: userIds } } });
      const have = new Set(current.members.map((m) => m.userId));
      const add = userIds.filter((uid) => !have.has(uid));
      if (add.length) await tx.vacationMember.createMany({ data: add.map((userId) => ({ scheduleId: id, userId })) });
    }
    if (blackouts) {
      await tx.vacationBlackout.deleteMany({ where: { scheduleId: id } });
      if (blackouts.length) {
        await tx.vacationBlackout.createMany({
          data: blackouts.map((b) => ({ scheduleId: id, title: b.title, reason: b.reason, startYmd: b.startYmd, endYmd: b.endYmd })),
        });
      }
    }
    await tx.vacationChange.create({
      data: {
        actorId: actor.id,
        scheduleId: id,
        action: body.status ? `status:${body.status}` : "update",
        beforeJson: JSON.stringify({
          status: current.status,
          title: current.title,
          year: current.year,
          deadline: current.approvalDeadline,
          limit: current.concurrencyLimit,
          mode: current.concurrencyMode,
        }),
        afterJson: JSON.stringify({ ...data, userIds, blackouts }),
      },
    });
  });
  await audit({ userId: actor.id, action: "vacation.update", entity: "VacationSchedule", entityId: id, details: JSON.stringify(data).slice(0, 500), ip });
  if (mailKind) {
    // Сбой SMTP не должен откатить смену статуса: доставка ловит ошибки сама.
    void sendVacationTransitionMails({ scheduleId: id, year: current.year, kind: mailKind }).catch((e) => console.error("vacation.notify", e));
  }
  return loadView(actor, id);
}

/**
 * Мягкое удаление графика (кадровик/админ). Части, участники и журнал остаются в БД, в журнал пишется копия частей.
 * Удалённый график не виден в списке, не открывается и не участвует в норме года. Утверждённый — только с точным названием.
 */
export async function deleteVacation(actor: SessionUser, id: string, body: { confirmTitle?: string }, ip: string) {
  assertManager(actor);
  const row = await prisma.vacationSchedule.findFirst({
    where: { id, deletedAt: null },
    include: { members: { select: { userId: true } }, periods: { orderBy: [{ userId: "asc" }, { startYmd: "asc" }] } },
  });
  if (!row) throw new VacationError(404, "График не найден");
  const status = asStatus(row.status);
  const check = scheduleDeleteCheck(status, row.title, body?.confirmTitle);
  if (!check.ok) throw new VacationError(409, check.message, { needsTitle: true, title: row.title });
  const snapshot = {
    title: row.title,
    year: row.year,
    status: row.status,
    deadline: row.approvalDeadline,
    limit: row.concurrencyLimit,
    mode: row.concurrencyMode,
    userIds: row.members.map((m) => m.userId),
    periods: row.periods.map((p) => ({ id: p.id, userId: p.userId, start: p.startYmd, end: p.endYmd, agreed: p.agreedEarly, source: p.source })),
  };
  await prisma.$transaction(async (tx) => {
    const res = await tx.vacationSchedule.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), deletedById: actor.id } });
    if (res.count !== 1) throw new VacationError(409, "График уже удалён");
    await tx.vacationChange.create({
      data: { scheduleId: id, actorId: actor.id, action: "delete", beforeJson: JSON.stringify(snapshot), afterJson: JSON.stringify({ deleted: true }) },
    });
  });
  await audit({
    userId: actor.id,
    action: "vacation.delete",
    entity: "VacationSchedule",
    entityId: id,
    details: `${row.title} (${status}), частей ${row.periods.length}, сотрудников ${row.members.length}`,
    ip,
  });
  return { ok: true as const, id, periods: row.periods.length, members: row.members.length };
}

/** Удалённые графики — только кадровику/админу, для восстановления. */
export async function listDeletedVacations(actor: SessionUser) {
  if (!canManageVacations(actor)) return [];
  const rows = await prisma.vacationSchedule.findMany({
    where: { deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    take: 50,
    include: { _count: { select: { members: true, periods: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    year: r.year,
    title: r.title,
    status: asStatus(r.status),
    deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
    members: r._count.members,
    periods: r._count.periods,
  }));
}

export async function restoreVacation(actor: SessionUser, id: string, ip: string) {
  assertManager(actor);
  const row = await prisma.vacationSchedule.findFirst({ where: { id, deletedAt: { not: null } }, select: { id: true, title: true, deletedAt: true } });
  if (!row) throw new VacationError(404, "Удалённый график не найден");
  await prisma.$transaction(async (tx) => {
    await tx.vacationSchedule.update({ where: { id }, data: { deletedAt: null, deletedById: "" } });
    await tx.vacationChange.create({
      data: { scheduleId: id, actorId: actor.id, action: "restore", beforeJson: JSON.stringify({ deletedAt: row.deletedAt?.toISOString() }), afterJson: "" },
    });
  });
  await audit({ userId: actor.id, action: "vacation.restore", entity: "VacationSchedule", entityId: id, details: row.title, ip });
  return loadView(actor, id);
}

function cleanIncoming(raw: unknown): PeriodDraft[] {
  if (!Array.isArray(raw)) throw new VacationError(400, "Нет периодов");
  return raw.map((item) => {
    const row = item as Record<string, unknown>;
    const startYmd = String(row.startYmd || "");
    const endYmd = String(row.endYmd || "");
    const source = String(row.source || "manual");
    return {
      userId: "",
      startYmd,
      endYmd,
      agreedEarly: Boolean(row.agreedEarly),
      source: (source === "wish" || source === "proposed" || source === "import" || source === "manual" ? source : "manual") as PeriodSource,
    };
  });
}

export async function saveUserPeriods(
  actor: SessionUser,
  id: string,
  body: { userId?: string; periods?: unknown; confirmSoft?: boolean; allowInvalid?: boolean },
  ip: string,
) {
  assertWriter(actor);
  const userId = String(body.userId || "");
  const view = await loadView(actor, id);
  const manager = canManageVacations(actor);
  if (!manager) {
    if (actor.id !== userId) throw new VacationError(403, "Можно править только свой отпуск");
    if (!employeeMayEditStatus(view.status)) throw new VacationError(403, "После передачи на согласование правки только у кадровика");
    if (!view.people.some((p) => p.userId === actor.id)) throw new VacationError(403, "Вас нет в этом графике");
  } else if (!view.people.some((p) => p.userId === userId)) {
    throw new VacationError(400, "Сотрудника нет в графике");
  }
  let incoming = cleanIncoming(body.periods).map((p) => ({ ...p, userId, source: p.source || "manual" }));
  if (body.confirmSoft) {
    const person = view.people.find((p) => p.userId === userId);
    incoming = applyConfirmSoft(incoming, person?.hireYmd);
  }
  const before = view.periods.filter((p) => p.userId === userId);
  // Удаление части не блокируется правилами: дней и людей в отпуске становится только меньше.
  const removal = isPureRemoval(before, incoming);
  const nextAll = [...view.periods.filter((p) => p.userId !== userId), ...incoming];
  const violations = validatePeriods(
    {
      year: view.year,
      holidays: view.holidays,
      blackouts: view.blackouts,
      limit: view.concurrencyLimit,
      mode: view.concurrencyMode,
      people: view.people,
      periods: nextAll,
    },
    userId,
  );
  const { hard, soft } = hardAndSoft(violations);
  if (body.allowInvalid && !manager) throw new VacationError(403, "Сохранить с нарушениями может только кадровик");
  if (!removal) {
    if (hard.length && !body.allowInvalid) throw new VacationError(400, hard[0].message, { violations });
    if (soft.length && !body.confirmSoft && !body.allowInvalid) throw new VacationError(409, soft[0].message, { violations, needsConfirm: true });
  }
  await prisma.$transaction(async (tx) => {
    await tx.vacationPeriod.deleteMany({ where: { scheduleId: id, userId } });
    if (incoming.length) {
      await tx.vacationPeriod.createMany({
        data: incoming.map((p) => ({
          scheduleId: id,
          userId,
          startYmd: p.startYmd,
          endYmd: p.endYmd,
          agreedEarly: Boolean(p.agreedEarly),
          source: p.source || "manual",
        })),
      });
    }
    await tx.vacationChange.create({
      data: {
        scheduleId: id,
        actorId: actor.id,
        targetUserId: userId,
        action: removal ? "periods:remove" : "periods",
        beforeJson: dumpPeriods(before),
        afterJson: dumpPeriods(incoming),
      },
    });
  });
  await audit({
    userId: actor.id,
    action: "vacation.periods",
    entity: "VacationPeriod",
    entityId: id,
    details: `${userId} ${dumpPeriods(before)} → ${dumpPeriods(incoming)}`.slice(0, 2000),
    ip,
  });
  const fresh = await loadView(actor, id);
  return { view: fresh, violations: body.allowInvalid || removal ? violations : [] };
}

export async function proposeVacation(actor: SessionUser, id: string, ip: string) {
  assertManager(actor);
  const view = await loadView(actor, id);
  const locked = view.periods.filter((p) => p.source !== "proposed");
  const { periods, notes } = proposeSchedule({
    year: view.year,
    people: view.people,
    holidays: view.holidays,
    blackouts: view.blackouts,
    existing: locked,
    limit: view.concurrencyLimit,
    mode: view.concurrencyMode,
  });
  await prisma.$transaction(async (tx) => {
    await tx.vacationPeriod.deleteMany({ where: { scheduleId: id } });
    if (periods.length) {
      await tx.vacationPeriod.createMany({
        data: periods.map((p) => ({
          scheduleId: id,
          userId: p.userId,
          startYmd: p.startYmd,
          endYmd: p.endYmd,
          agreedEarly: Boolean(p.agreedEarly),
          source: p.source || "proposed",
        })),
      });
    }
    await tx.vacationChange.create({
      data: {
        scheduleId: id,
        actorId: actor.id,
        action: "propose",
        beforeJson: dumpPeriods(view.periods),
        afterJson: JSON.stringify({ periods: dumpPeriods(periods), notes }),
      },
    });
  });
  await audit({ userId: actor.id, action: "vacation.propose", entity: "VacationSchedule", entityId: id, details: notes.map((n) => n.text).join("; ").slice(0, 500), ip });
  return { view: await loadView(actor, id), notes };
}

function peopleForMatch(view: VacationView): MatchPerson[] {
  return view.people.map((p) => ({ id: p.userId, lastName: p.lastName, firstName: p.firstName, middleName: p.middleName }));
}

export function previewRows(view: VacationView, rows: ParsedRow[], overrides?: Record<string, string>): ImportPreviewRow[] {
  const directory = peopleForMatch(view);
  return rows.map((row, index) => {
    const auto = matchEmployeeName(row.rawName, directory);
    const forced = overrides?.[String(index)] || overrides?.[row.rawName] || "";
    const userId = forced || (auto.status === "matched" ? auto.userId : null);
    const periods = userId ? row.periods.map((p) => ({ userId, startYmd: p.startYmd, endYmd: p.endYmd, source: "import" as const })) : [];
    const others = view.periods.filter((p) => p.userId !== userId);
    const violations = userId
      ? validatePeriods(
          {
            year: view.year,
            holidays: view.holidays,
            blackouts: view.blackouts,
            limit: view.concurrencyLimit,
            mode: view.concurrencyMode,
            people: view.people,
            periods: [...others, ...periods],
          },
          userId,
        )
      : [];
    return {
      ...row,
      matchStatus: forced ? "matched" : auto.status,
      userId,
      suggestions: auto.suggestions,
      violations,
    };
  });
}

export async function previewImport(actor: SessionUser, id: string, text: string) {
  const view = await loadView(actor, id);
  if (!canManageVacations(actor)) throw new VacationError(403, "Загружает документ кадровик");
  const rows = parseScheduleText(text, view.year);
  return { rows: previewRows(view, rows) };
}

export async function commitImport(
  actor: SessionUser,
  id: string,
  body: { rows?: { userId?: string; periods?: { startYmd: string; endYmd: string }[]; skip?: boolean }[]; allowInvalid?: boolean },
  ip: string,
) {
  assertManager(actor);
  const view = await loadView(actor, id);
  const accepted: PeriodDraft[] = [];
  const replaced = new Set<string>();
  const rejected: { userId: string; violations: Violation[] }[] = [];
  for (const row of body.rows || []) {
    if (row.skip) continue;
    const userId = String(row.userId || "");
    if (!view.people.some((p) => p.userId === userId)) {
      rejected.push({ userId, violations: [{ code: "range", severity: "hard", userId, message: "Сотрудник не выбран или его нет в графике" }] });
      continue;
    }
    const periods = (row.periods || []).map((p) => ({ userId, startYmd: String(p.startYmd), endYmd: String(p.endYmd), source: "import" as const }));
    const violations = validatePeriods(
      {
        year: view.year,
        holidays: view.holidays,
        blackouts: view.blackouts,
        limit: view.concurrencyLimit,
        mode: view.concurrencyMode,
        people: view.people,
        periods: [...view.periods.filter((p) => p.userId !== userId && !replaced.has(p.userId)), ...accepted, ...periods],
      },
      userId,
    );
    const { hard } = hardAndSoft(violations);
    if (hard.length && !body.allowInvalid) {
      rejected.push({ userId, violations });
      continue;
    }
    replaced.add(userId);
    for (let i = accepted.length - 1; i >= 0; i--) if (accepted[i].userId === userId) accepted.splice(i, 1);
    accepted.push(...periods);
  }
  if (!accepted.length && rejected.length) throw new VacationError(400, rejected[0].violations[0]?.message || "Нечего сохранять", { rejected });
  const touched = [...new Set(accepted.map((p) => p.userId))];
  await prisma.$transaction(async (tx) => {
    if (touched.length) await tx.vacationPeriod.deleteMany({ where: { scheduleId: id, userId: { in: touched } } });
    if (accepted.length) {
      await tx.vacationPeriod.createMany({
        data: accepted.map((p) => ({
          scheduleId: id,
          userId: p.userId,
          startYmd: p.startYmd,
          endYmd: p.endYmd,
          agreedEarly: false,
          source: "import",
        })),
      });
    }
    await tx.vacationChange.create({
      data: {
        scheduleId: id,
        actorId: actor.id,
        action: "import",
        beforeJson: dumpPeriods(view.periods.filter((p) => touched.includes(p.userId))),
        afterJson: dumpPeriods(accepted),
      },
    });
  });
  await audit({ userId: actor.id, action: "vacation.import", entity: "VacationSchedule", entityId: id, details: `rows ${touched.length}, invalid ${body.allowInvalid ? "kept" : "skipped"}`, ip });
  return { view: await loadView(actor, id), rejected };
}
