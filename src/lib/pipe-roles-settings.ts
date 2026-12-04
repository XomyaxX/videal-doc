/**
 * Сохранение настроек плана по ролям (общий пул, факт режиссёра, имена Александр/Михаил/Кирилл) и начальное наполнение отдела.
 * Одна реализация для API (кнопка «Сохранить настройки») и для скрипта scripts/maksarg-roles-apply.ts.
 */
import { prisma } from "./prisma";
import { addYmd } from "./dates";
import { monthOfYmd } from "./pipe-month";
import {
  PIPE_ROLE_LABEL,
  ROLE_NAME_SLOTS,
  ROLE_UNIT,
  mergeRoleSettings,
  nameSlotState,
  readRoleSettings,
  type PipeRole,
  type RoleSettings,
} from "./pipe-roles";

export type SettingsResult =
  | { ok: true; was: RoleSettings; became: RoleSettings; changes: string[] }
  | { ok: false; error: string; status?: number };

/** Закрыт ли месяц даты (PipeMonthLock без снятия). Закрытый месяц не получает новых назначений и замен. */
export async function isMonthLockedFor(dept: string, ymd: string): Promise<boolean> {
  const lock = await prisma.pipeMonthLock.findUnique({ where: { dept_month: { dept, month: monthOfYmd(ymd) } } });
  return Boolean(lock && !lock.unlockedAt);
}

type SlotOp =
  | { kind: "create"; slotIndex: number; userId: string | null; startsOn: string }
  | { kind: "update"; id: string; data: { userId?: string | null; startsOn?: string; stubName?: string } }
  | { kind: "replace"; slotIndex: number; closeId: string; endsOn: string; userId: string | null; startsOn: string };

/**
 * Что сделать со слотами, чтобы текущая карта имён стала фактом в БД, не теряя историю.
 * Замена человека в слоте (А → Б или А → «не назначено») НЕ перезаписывает строку А: строка закрывается последним днём А,
 * с даты замены открывается новая строка. Так план/факт А за его дни остаются, а Б считается только с даты закрепления.
 */
async function planSlotOps(opts: { dept: string; today: string; next: RoleSettings }): Promise<{ ok: true; ops: SlotOp[]; notes: string[] } | { ok: false; error: string; status?: number }> {
  const { dept, today, next } = opts;
  const ops: SlotOp[] = [];
  const notes: string[] = [];
  for (const [slotIndex, slot] of ROLE_NAME_SLOTS.entries()) {
    const st = nameSlotState(next.nameMap, slot.key);
    const wantUser = st.status === "assigned" ? st.userId : null;
    const rows = await prisma.pipeRoleAssign.findMany({
      where: { dept, stubKey: slot.key, role: "prompt_director" },
      orderBy: [{ startsOn: "asc" }, { createdAt: "asc" }],
    });
    const open = [...rows].reverse().find((r) => !r.endsOn) || null;
    const startsOn = (st.status === "assigned" && st.startsOn) || today;
    if (!open) {
      if (wantUser && (await isMonthLockedFor(dept, startsOn))) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(startsOn)} закрыт: «${slot.label}» нельзя закрепить с ${startsOn}` };
      ops.push({ kind: "create", slotIndex, userId: wantUser, startsOn });
      continue;
    }
    if ((open.userId || null) === wantUser) {
      const data: { startsOn?: string; stubName?: string } = {};
      if (wantUser && st.status === "assigned" && st.startsOn && st.startsOn !== open.startsOn) {
        if (await isMonthLockedFor(dept, st.startsOn)) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(st.startsOn)} закрыт: дату закрепления «${slot.label}» менять нельзя` };
        data.startsOn = st.startsOn;
      }
      if (open.stubName !== slot.label) data.stubName = slot.label;
      if (Object.keys(data).length) ops.push({ kind: "update", id: open.id, data });
      continue;
    }
    if (!open.userId && wantUser) {
      if (await isMonthLockedFor(dept, startsOn)) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(startsOn)} закрыт: «${slot.label}» нельзя закрепить с ${startsOn}` };
      ops.push({ kind: "update", id: open.id, data: { userId: wantUser, startsOn, stubName: slot.label } });
      notes.push(`слот ${slot.label}: закрепление с ${startsOn}`);
      continue;
    }
    // был человек А: замена на Б или снятие
    const factCount = await prisma.pipeRoleFact.count({ where: { assignId: open.id } });
    const replaceFrom = wantUser ? startsOn : addYmd(today, 1);
    const closeOn = wantUser ? addYmd(replaceFrom, -1) : today;
    if (wantUser && replaceFrom <= open.startsOn) {
      if (factCount > 0) return { ok: false, error: `«${slot.label}»: у прежнего сотрудника есть факт, дата замены ${replaceFrom} не позже его начала ${open.startsOn}` };
      if (await isMonthLockedFor(dept, replaceFrom)) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(replaceFrom)} закрыт: «${slot.label}» нельзя заменить с ${replaceFrom}` };
      ops.push({ kind: "update", id: open.id, data: { userId: wantUser, startsOn: replaceFrom, stubName: slot.label } });
      continue;
    }
    if (!wantUser && closeOn < open.startsOn) {
      // Человек ещё не начал (старт в будущем): закрывать «по сегодня» нельзя — получился бы конец раньше начала.
      // Назначение аннулируется: строка остаётся без сотрудника, период не пишется.
      if (factCount > 0) return { ok: false, error: `«${slot.label}»: у сотрудника есть факт до его начала ${open.startsOn}; снять нельзя` };
      if (await isMonthLockedFor(dept, open.startsOn)) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(open.startsOn)} закрыт: «${slot.label}» нельзя снять` };
      ops.push({ kind: "update", id: open.id, data: { userId: null } });
      notes.push(`слот ${slot.label}: назначение с ${open.startsOn} не началось, снято без периода`);
      continue;
    }
    const after = await prisma.pipeRoleFact.count({ where: { assignId: open.id, ymd: { gt: closeOn } } });
    if (after > 0) return { ok: false, error: `«${slot.label}»: у прежнего сотрудника есть факт после ${closeOn}; замена с ${replaceFrom} невозможна` };
    if (await isMonthLockedFor(dept, replaceFrom)) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(replaceFrom)} закрыт: «${slot.label}» нельзя заменить с ${replaceFrom}` };
    ops.push({ kind: "replace", slotIndex, closeId: open.id, endsOn: closeOn, userId: wantUser, startsOn: replaceFrom });
    notes.push(wantUser ? `слот ${slot.label}: замена с ${replaceFrom}, прежний сотрудник до ${closeOn}` : `слот ${slot.label}: снят, прежний сотрудник до ${closeOn}`);
  }
  return { ok: true, ops, notes };
}

async function activeUserOrNull(id: string) {
  return prisma.user.findFirst({ where: { id, deletedAt: null, status: "active" }, select: { id: true } });
}

export async function saveRoleSettings(opts: {
  dept: string;
  actorId: string;
  today: string;
  input: Record<string, unknown>;
  dryRun?: boolean;
}): Promise<SettingsResult> {
  const { dept, actorId, today, input } = opts;
  const row = await prisma.pipeRoleSettings.findUnique({ where: { dept } });
  const was = readRoleSettings(row);
  const merged = mergeRoleSettings(was, input);
  if (!merged.ok) return merged;
  const next = merged.settings;
  for (const slot of ROLE_NAME_SLOTS) {
    const st = nameSlotState(next.nameMap, slot.key);
    if (st.status === "assigned" && !(await activeUserOrNull(st.userId))) {
      return { ok: false, error: `Нельзя назначить «${slot.label}»: нет активного сотрудника` };
    }
  }
  const changes: string[] = [];
  if (was.directorMode !== next.directorMode) changes.push(`directorMode ${was.directorMode} → ${next.directorMode}`);
  if (was.directorPool !== next.directorPool) changes.push(`directorPool ${was.directorPool} → ${next.directorPool}`);
  if (was.directorFactEnabled !== next.directorFactEnabled) changes.push(`directorFactEnabled ${was.directorFactEnabled} → ${next.directorFactEnabled}`);
  const slotsTouched = input.nameMap !== undefined;
  for (const slot of ROLE_NAME_SLOTS) {
    const a = nameSlotState(was.nameMap, slot.key);
    const b = nameSlotState(next.nameMap, slot.key);
    const sa = a.status === "assigned" ? a.userId : "—";
    const sb = b.status === "assigned" ? b.userId : "—";
    if (sa !== sb) changes.push(`слот ${slot.label}: ${sa} → ${sb}`);
  }
  let slotPlan: { ops: SlotOp[]; notes: string[] } = { ops: [], notes: [] };
  if (slotsTouched) {
    const planned = await planSlotOps({ dept, today, next });
    if (!planned.ok) return planned;
    slotPlan = planned;
    changes.push(...planned.notes);
  }
  if (opts.dryRun) return { ok: true, was, became: next, changes };

  const nameMapJson = JSON.stringify(next.nameMap);
  await prisma.pipeRoleSettings.upsert({
    where: { dept },
    create: { dept, directorMode: next.directorMode, directorPool: next.directorPool, directorFactEnabled: next.directorFactEnabled, nameMapJson, updatedById: actorId },
    update: { directorMode: next.directorMode, directorPool: next.directorPool, directorFactEnabled: next.directorFactEnabled, nameMapJson, updatedById: actorId },
  });
  for (const op of slotPlan.ops) {
    if (op.kind === "update") {
      await prisma.pipeRoleAssign.update({ where: { id: op.id }, data: op.data });
    } else if (op.kind === "create") {
      const slot = ROLE_NAME_SLOTS[op.slotIndex];
      await prisma.pipeRoleAssign.create({
        data: { dept, role: "prompt_director", userId: op.userId, startsOn: op.startsOn, stubKey: slot.key, stubName: slot.label, note: "", sortOrder: op.slotIndex, createdById: actorId },
      });
    } else {
      const slot = ROLE_NAME_SLOTS[op.slotIndex];
      await prisma.pipeRoleAssign.update({ where: { id: op.closeId }, data: { endsOn: op.endsOn } });
      await prisma.pipeRoleAssign.create({
        data: { dept, role: "prompt_director", userId: op.userId, startsOn: op.startsOn, stubKey: slot.key, stubName: slot.label, note: "", sortOrder: op.slotIndex, createdById: actorId },
      });
    }
  }
  return { ok: true, was, became: next, changes };
}

export type BootstrapPerson = { role: PipeRole; userId: string; startsOn: string };
export type BootstrapStub = { key: string; name: string; startsOn?: string };

/**
 * Начальное наполнение отдела после миграции: строка настроек (значения по умолчанию), нормы, слоты Александр/Михаил/Кирилл
 * (без людей — «не назначено»), названные люди, заглушки «ожидает добавления в CRM». Идемпотентно: существующее не перезаписывает.
 */
export async function bootstrapRoles(opts: {
  dept: string;
  actorId: string;
  effectiveFrom: string;
  promptMinutesPerMonth: number;
  conceptPerWorkday: number;
  people: BootstrapPerson[];
  stubs: BootstrapStub[];
  dryRun?: boolean;
}): Promise<{ ok: true; changes: string[] } | { ok: false; error: string }> {
  const { dept, actorId, effectiveFrom } = opts;
  // Денис и остальные ожидаемые — слоты (ROLE_NAME_SLOTS), отдельная заглушка с тем же ключом не создаётся.
  const stubs = opts.stubs.filter((x) => !ROLE_NAME_SLOTS.some((sl) => sl.key === x.key));
  const changes: string[] = [];
  const settings = await prisma.pipeRoleSettings.findUnique({ where: { dept } });
  if (!settings) changes.push("настройки отдела: создать (общий пул, факт режиссёра выкл, имена не назначены)");
  const normCount = await prisma.pipeRoleNorm.count({ where: { dept } });
  if (normCount === 0) changes.push(`нормы с ${effectiveFrom}: ПР ${opts.promptMinutesPerMonth} мин/мес, концепт ${opts.conceptPerWorkday}/раб. день, режиссёр = факт ПР`);
  const existing = await prisma.pipeRoleAssign.findMany({ where: { dept }, select: { id: true, role: true, userId: true, stubKey: true } });
  for (const [index, slot] of ROLE_NAME_SLOTS.entries()) {
    if (!existing.some((a) => a.stubKey === slot.key)) changes.push(`слот «${slot.label}»: создать (не назначено)`);
    void index;
  }
  for (const s of stubs) {
    if (!existing.some((a) => a.stubKey === s.key)) changes.push(`заглушка «${s.name}» (ожидает добавления в CRM): создать`);
  }
  for (const person of opts.people) {
    const u = await activeUserOrNull(person.userId);
    if (!u) return { ok: false, error: `Нет активного сотрудника ${person.userId} для роли ${PIPE_ROLE_LABEL[person.role]}` };
    if (!existing.some((a) => a.role === person.role && a.userId === person.userId)) changes.push(`${PIPE_ROLE_LABEL[person.role]}: назначить ${person.userId} с ${person.startsOn}`);
  }
  if (opts.dryRun) return { ok: true, changes };

  if (!settings) {
    await prisma.pipeRoleSettings.create({ data: { dept, directorMode: "shared", directorPool: "shared", directorFactEnabled: false, nameMapJson: "{}", updatedById: actorId } });
  }
  if (normCount === 0) {
    await prisma.pipeRoleNorm.createMany({
      data: [
        { dept, role: "prompt_director", unit: ROLE_UNIT.prompt_director, amount: opts.promptMinutesPerMonth, period: "month", effectiveFrom, createdById: actorId },
        { dept, role: "director", unit: ROLE_UNIT.director, amount: 0, period: "derived_prompt_fact", effectiveFrom, createdById: actorId },
        { dept, role: "concept_artist", unit: ROLE_UNIT.concept_artist, amount: opts.conceptPerWorkday, period: "workday", effectiveFrom, createdById: actorId },
      ],
    });
  }
  let order = existing.length;
  for (const [index, slot] of ROLE_NAME_SLOTS.entries()) {
    if (!existing.some((a) => a.stubKey === slot.key)) {
      await prisma.pipeRoleAssign.create({
        data: { dept, role: "prompt_director", userId: null, startsOn: effectiveFrom, stubKey: slot.key, stubName: slot.label, note: "", sortOrder: index, createdById: actorId },
      });
    }
  }
  for (const s of stubs) {
    if (!existing.some((a) => a.stubKey === s.key)) {
      await prisma.pipeRoleAssign.create({
        data: { dept, role: "prompt_director", userId: null, startsOn: s.startsOn || effectiveFrom, stubKey: s.key, stubName: s.name, note: "", sortOrder: 10 + order++, createdById: actorId },
      });
    }
  }
  for (const person of opts.people) {
    if (!existing.some((a) => a.role === person.role && a.userId === person.userId)) {
      await prisma.pipeRoleAssign.create({
        data: { dept, role: person.role, userId: person.userId, startsOn: person.startsOn, note: "", sortOrder: await prisma.pipeRoleAssign.count({ where: { dept, role: person.role } }), createdById: actorId },
      });
    }
  }
  return { ok: true, changes };
}

function isRealYmd(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export type LinksResult = { ok: true; changes: string[] } | { ok: false; error: string; status?: number };

/**
 * Режим assigned: какие ПР закреплены за режиссёром с даты startsOn. Один ПР в один день — у одного режиссёра: если ПР уже
 * был закреплён за другим, то закрепление закрывается днём до startsOn. История не теряется: прежнее закрепление закрывается
 * днём до startsOn; закрепление, которое ещё не началось (startsOn позже новой даты), заменяется. Дата внутри закрытого месяца — отказ.
 * Закрепление действует только с своей startsOn (план по дням это учитывает).
 */
export async function saveDirectorLinks(opts: {
  dept: string;
  actorId: string;
  directorAssignId: string;
  promptAssignIds: string[];
  startsOn: string;
  dryRun?: boolean;
}): Promise<LinksResult> {
  const { dept, actorId, startsOn } = opts;
  if (!isRealYmd(startsOn)) return { ok: false, error: "Укажите дату начала закрепления (ГГГГ-ММ-ДД)" };
  if (await isMonthLockedFor(dept, startsOn)) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(startsOn)} закрыт: закрепление с ${startsOn} менять нельзя` };
  const director = await prisma.pipeRoleAssign.findFirst({ where: { id: opts.directorAssignId, dept, role: "director" } });
  if (!director) return { ok: false, status: 404, error: "Режиссёр не найден в плане отдела" };
  if (director.endsOn && director.endsOn < startsOn) return { ok: false, error: `Режиссёр в роли до ${director.endsOn}: закрепить с ${startsOn} нельзя` };
  const want = [...new Set(opts.promptAssignIds.map(String).filter(Boolean))];
  const prompts = want.length ? await prisma.pipeRoleAssign.findMany({ where: { id: { in: want }, dept, role: "prompt_director" } }) : [];
  if (prompts.length !== want.length) return { ok: false, status: 404, error: "Промт-режиссёр не найден в плане отдела" };
  for (const p of prompts) if (p.endsOn && p.endsOn < startsOn) return { ok: false, error: `Строка ПР закрыта ${p.endsOn}: закрепить с ${startsOn} нельзя` };
  const existing = await prisma.pipeRoleLink.findMany({ where: { dept, directorAssignId: director.id } });
  const others = want.length
    ? await prisma.pipeRoleLink.findMany({ where: { dept, promptAssignId: { in: want }, directorAssignId: { not: director.id } } })
    : [];
  const label = (id: string) => {
    const p = prompts.find((x) => x.id === id);
    return p ? (p.stubName || p.userId || id) : id;
  };
  const changes: string[] = [];
  type Tx = Pick<typeof prisma, "pipeRoleLink">;
  const ops: ((tx: Tx) => Promise<unknown>)[] = [];
  const kept = new Set<string>();
  for (const l of existing) {
    if (l.endsOn && l.endsOn < startsOn) continue; // уже закончилось до новой даты — история
    const stays = want.includes(l.promptAssignId);
    if (stays && l.startsOn <= startsOn && !l.endsOn) {
      kept.add(l.promptAssignId);
      continue;
    }
    if (l.startsOn < startsOn) {
      const endsOn = addYmd(startsOn, -1);
      changes.push(`закрепление ${l.promptAssignId} закрыть ${endsOn}`);
      ops.push((tx) => tx.pipeRoleLink.update({ where: { id: l.id }, data: { endsOn } }));
    } else {
      if (await isMonthLockedFor(dept, l.startsOn)) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(l.startsOn)} закрыт: закрепление с ${l.startsOn} не заменить` };
      changes.push(`закрепление ${l.promptAssignId} с ${l.startsOn} заменить новым с ${startsOn}`);
      ops.push((tx) => tx.pipeRoleLink.delete({ where: { id: l.id } }));
    }
  }
  // Один ПР — у одного режиссёра в каждый день: прежнее закрепление другого режиссёра закрывается днём раньше.
  for (const l of others) {
    if (l.endsOn && l.endsOn < startsOn) continue;
    if (l.startsOn < startsOn) {
      const endsOn = addYmd(startsOn, -1);
      changes.push(`прежнее закрепление ПР ${l.promptAssignId} за другим режиссёром закрыть ${endsOn}`);
      ops.push((tx) => tx.pipeRoleLink.update({ where: { id: l.id }, data: { endsOn } }));
    } else {
      if (await isMonthLockedFor(dept, l.startsOn)) return { ok: false, status: 403, error: `Месяц ${monthOfYmd(l.startsOn)} закрыт: закрепление с ${l.startsOn} не заменить` };
      changes.push(`прежнее закрепление ПР ${l.promptAssignId} за другим режиссёром с ${l.startsOn} снять (перенесено)`);
      ops.push((tx) => tx.pipeRoleLink.delete({ where: { id: l.id } }));
    }
  }
  for (const id of want) {
    if (kept.has(id)) continue;
    changes.push(`закрепить ${label(id)} за режиссёром с ${startsOn}`);
    ops.push((tx) => tx.pipeRoleLink.create({ data: { dept, directorAssignId: director.id, promptAssignId: id, startsOn, createdById: actorId } }));
  }
  if (!opts.dryRun && ops.length) await prisma.$transaction(async (tx) => { for (const op of ops) await op(tx); });
  return { ok: true, changes };
}
