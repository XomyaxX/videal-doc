/**
 * Сценарии QA v2 (Q1–Q6, отчёт QA 02.12.2026) как тесты пакета: временная БД (prisma db push), декабрь 2026, вымышленные люди.
 * Календарь — как в проде сейчас (в Holiday нет 31.12.2026 → 23 рабочих дня); там, где важно, отдельно проверяется
 * тот же месяц после строки Holiday 31.12 (перенос выходного, постановление Правительства № 1466) — её добавляет пакет v3.
 * Проверяется поведение: что видит лид/сотрудник, что вернёт API и выгрузка.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import Module from "node:module";
import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./types";
import { pendingSummary, possibleTitle, type RolePlanPayload } from "./pipe-roles";

// RolePlan.tsx импортирует day-plan.css — для рендера в node CSS не нужен
(Module as unknown as { _extensions: Record<string, unknown> })._extensions[".css"] = () => {};

const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "vd-roles-qa-"));
const db = join(dir, "test.db");
process.env.DATABASE_URL = `file:${db}`;

const M = "2026-12";
const D = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;
const DEPT = "maksarg";

type Mods = {
  prisma: PrismaClient;
  load: typeof import("./pipe-roles-server");
  act: typeof import("./pipe-roles-actions");
  set: typeof import("./pipe-roles-settings");
  exp: typeof import("./pipe-roles-export");
  board: typeof import("./pipe-board");
  hol: typeof import("./holidays");
};
let m: Mods;
let seq = 0;
let adminRoleId = "";
let empRoleId = "";

type U = { id: string; login: string; s: SessionUser };
function sess(u: { id: string; login: string; roleCode: string; departmentName?: string | null; permissions?: string[] }): SessionUser {
  return {
    id: u.id, login: u.login, lastName: "Тест", firstName: u.login, middleName: "", fullName: `Тест ${u.login}`, phone: "", email: "",
    roleId: "", roleCode: u.roleCode, roleName: u.roleCode, permissions: u.permissions || [], mustChangePassword: false, totpEnabled: true, totpOk: true,
    photoFileId: "", departmentId: null, departmentName: u.departmentName ?? null, extraDeptIds: [], extraDeptNames: [], positionId: null, positionName: null,
    status: "active", prodScope: "",
  } as unknown as SessionUser;
}
async function mkUser(prefix: string, opts: { roleCode?: string; departmentName?: string | null; permissions?: string[] } = {}): Promise<U> {
  seq += 1;
  const roleCode = opts.roleCode || "employee";
  const login = `t.${prefix}${seq}`;
  const u = await m.prisma.user.create({
    data: { login, passwordHash: "x", lastName: `Т${prefix}${seq}`, firstName: "Тест", middleName: "", status: "active", mustChangePassword: false, totpEnabled: false, roleId: roleCode === "employee" ? empRoleId : adminRoleId },
  });
  return { id: u.id, login, s: sess({ id: u.id, login, roleCode, departmentName: opts.departmentName ?? "Максарг", permissions: opts.permissions ?? ["prod.view"] }) };
}

async function reset() {
  const p = m.prisma;
  await p.pipeRoleFact.deleteMany({});
  await p.pipeRoleLink.deleteMany({});
  await p.pipeRoleAssign.deleteMany({});
  await p.pipeRoleNorm.deleteMany({});
  await p.pipeRoleSettings.deleteMany({});
  await p.pipeMonthLock.deleteMany({});
  await p.pipeDayPlanner.deleteMany({});
  await p.userSuspension.deleteMany({});
  await p.hrRequest.deleteMany({});
  await p.holiday.deleteMany({});
  await m.hol.refreshHolidays(true);
}

const call = (u: { s: SessionUser }, body: Record<string, unknown>) => m.act.runRoleAction(u.s, { dept: DEPT, ...body });
async function view(u: { s: SessionUser }, ymd = D(10)): Promise<RolePlanPayload> {
  const p = await m.load.loadPipeRoles(u.s, DEPT, ymd);
  assert.ok(p, "план загружен");
  return p;
}
const group = (p: RolePlanPayload, role: string) => p.groups.find((g) => g.role === role)!;
const rowsOf = (p: RolePlanPayload, role: string) => group(p, role).rows;
const prRow = (p: RolePlanPayload, key: string) => rowsOf(p, "prompt_director").find((r) => r.slotKey === key && !r.endsOn)!;
async function addFact(u: { s: SessionUser }, assignId: string, ymd: string, value: string) {
  const r = await call(u, { action: "setFact", assignId, ymd, value });
  assert.equal(r.status, 200, `setFact ${ymd}: ${JSON.stringify(r.json)}`);
}
async function confirmAll(lead: { s: SessionUser }, except: string[] = []) {
  for (const f of await m.prisma.pipeRoleFact.findMany({ where: { dept: DEPT, status: "submitted" } })) {
    if (except.includes(f.assignId)) continue;
    assert.equal((await call(lead, { action: "confirmFact", factId: f.id })).status, 200);
  }
}
async function addHoliday20261231() {
  await m.prisma.holiday.create({ data: { ymd: "2026-12-31", title: "Перенесённый выходной (постановление № 1466)", kind: "transfer", dayOff: true, greet: false } });
  await m.hol.refreshHolidays(true);
}

/** Декабрь: лид (админ), N режиссёров, ПР Александр/Михаил/Кирилл с 1.12, концепт с 1.12. */
async function dec(directors = 2) {
  await reset();
  const lead = await mkUser("lead", { roleCode: "admin" });
  await m.prisma.pipeDayPlanner.create({ data: { dept: DEPT, userId: lead.id, createdById: lead.id } });
  const dirs: U[] = [];
  for (let i = 0; i < directors; i++) dirs.push(await mkUser("dir"));
  const r = await m.set.bootstrapRoles({
    dept: DEPT, actorId: "system:test", effectiveFrom: "2026-01-01", promptMinutesPerMonth: 20, conceptPerWorkday: 17,
    people: dirs.map((d) => ({ role: "director" as const, userId: d.id, startsOn: "2026-01-01" })), stubs: [],
  });
  assert.ok(r.ok);
  const A = await mkUser("alex"), Mi = await mkUser("mikh"), K = await mkUser("kir"), Ar = await mkUser("arys");
  const b = await m.set.saveRoleSettings({ dept: DEPT, actorId: "system:test", today: D(1), input: { nameMap: { alexander: { userId: A.id, startsOn: D(1) }, mikhail: { userId: Mi.id, startsOn: D(1) }, kirill: { userId: K.id, startsOn: D(1) } } } });
  assert.ok(b.ok);
  assert.equal((await call(lead, { action: "assignRole", role: "concept_artist", userId: Ar.id, startsOn: D(1) })).status, 200);
  return { lead, dirs, A, Mi, K, Ar };
}

describe("QA-сценарии плана по ролям (Q1–Q6)", { concurrency: false }, () => {
  before(async () => {
    execSync("npx prisma db push --skip-generate --accept-data-loss", { cwd: root, env: { ...process.env, DATABASE_URL: `file:${db}` }, stdio: "pipe" });
    const { prisma } = await import("./prisma");
    m = {
      prisma,
      load: await import("./pipe-roles-server"),
      act: await import("./pipe-roles-actions"),
      set: await import("./pipe-roles-settings"),
      exp: await import("./pipe-roles-export"),
      board: await import("./pipe-board"),
      hol: await import("./holidays"),
    };
    adminRoleId = (await prisma.role.create({ data: { code: "admin", name: "Админ", permissions: "[]" } })).id;
    empRoleId = (await prisma.role.create({ data: { code: "employee", name: "Сотрудник", permissions: "[]" } })).id;
  });
  after(async () => {
    await m.prisma.$disconnect();
  });

  test("Q1 руками: декабрь (23 р.д. без 31.12), отстранение, факт/% от подтверждённого; после Holiday 31.12 — 22 р.д.", async () => {
    const { lead, Mi } = await dec(2);
    await m.prisma.userSuspension.create({ data: { userId: Mi.id, fromYmd: D(7), toYmd: D(11), reason: "qa", createdById: lead.id } });
    let p = await view(lead);
    const ca = rowsOf(p, "concept_artist")[0];
    assert.equal(prRow(p, "alexander").plan, 1200, "полный месяц = 20:00");
    assert.equal(prRow(p, "mikhail").plan, 939, "отстранение 07–11.12 (позиции 5–9 из 23): 1200 − (470 − 209) = 939 = 15:39");
    assert.equal(prRow(p, "kirill").plan, 1200);
    assert.equal(ca.plan, 17 * 23);
    await addFact(lead, prRow(p, "alexander").assignId, D(1), "7:30");
    await addFact(lead, prRow(p, "mikhail").assignId, D(2), "5:15");
    await addFact(lead, prRow(p, "kirill").assignId, D(2), "3:00");
    await addFact(lead, ca.assignId, D(1), "15");
    await addFact(lead, ca.assignId, D(2), "20");
    await confirmAll(lead, [prRow(p, "kirill").assignId]);
    p = await view(lead);
    const g = group(p, "prompt_director");
    assert.equal(g.plan, 3339);
    assert.equal(g.fact, 765, "основной факт — подтверждённый");
    assert.equal(g.factPending, 180, "неподтверждённое отдельно");
    assert.equal(g.pct, 23, "765 / 3339 = 22,9 → 23%");
    assert.equal(prRow(p, "alexander").pct, 38, "450/1200 = 37,5 → 38%");
    assert.equal(prRow(p, "mikhail").pct, 34, "315/939 = 33,5 → 34%");
    assert.equal(prRow(p, "kirill").pct, 0, "у Кирилла только неподтверждённое → 0%");
    assert.equal(prRow(p, "kirill").factPending, 180);
    for (const d of rowsOf(p, "director")) assert.equal(d.plan, 765, "общий пул: подтверждённый факт ПР, оба режиссёра весь месяц");
    // тот же месяц после строки Holiday 31.12.2026 (данные пакета v3)
    await addHoliday20261231();
    p = await view(lead);
    assert.equal(prRow(p, "mikhail").plan, 927, "N=22: 1200 − (491 − 218) = 927 = 15:27");
    assert.equal(rowsOf(p, "concept_artist")[0].plan, 17 * 22);
    assert.equal(prRow(p, "alexander").plan, 1200);
  });

  test("Q2 матрица 3×2 и закрепления через API (setLinks) с проверкой startsOn", async () => {
    const { lead, dirs } = await dec(2);
    let p = await view(lead);
    await addFact(lead, prRow(p, "alexander").assignId, D(1), "7:30");
    await addFact(lead, prRow(p, "mikhail").assignId, D(1), "5:15");
    await addFact(lead, prRow(p, "kirill").assignId, D(2), "3:01");
    await confirmAll(lead);
    p = await view(lead);
    const [d1, d2] = rowsOf(p, "director");
    const A = prRow(p, "alexander").assignId, Mi = prRow(p, "mikhail").assignId, K = prRow(p, "kirill").assignId;
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d1.assignId, promptAssignIds: [A, K], startsOn: D(1) })).status, 200);
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d2.assignId, promptAssignIds: [Mi], startsOn: D(1) })).status, 200);
    const emp = await mkUser("emp");
    assert.equal((await call(emp, { action: "setLinks", directorAssignId: d2.assignId, promptAssignIds: [A], startsOn: D(1) })).status, 403, "сотрудник закрепления не меняет");
    const dirUser = { s: sess({ id: dirs[0].id, login: dirs[0].login, roleCode: "employee", departmentName: "Максарг", permissions: ["prod.view"] }) };
    const expect: Record<string, [number, number, number]> = { shared: [946, 946, 946], split: [473, 473, 946], assigned: [631, 315, 946] };
    for (const pool of ["shared", "split", "assigned"] as const) for (const fact of [false, true]) {
      const input = pool === "assigned" ? { directorMode: "assigned", directorPool: "shared", directorFactEnabled: fact } : { directorMode: "shared", directorPool: pool, directorFactEnabled: fact };
      assert.ok((await m.set.saveRoleSettings({ dept: DEPT, actorId: "qa", today: D(2), input })).ok);
      const q = await view(lead, D(2));
      const dr = rowsOf(q, "director");
      assert.deepEqual([dr[0].plan, dr[1].plan, group(q, "director").plan], expect[pool], `${pool}/факт ${fact}`);
      const self = await call(dirUser, { action: "setFact", assignId: dr[0].assignId, ymd: D(2), value: "1:00" });
      const other = await call(dirUser, { action: "setFact", assignId: dr[1].assignId, ymd: D(2), value: "1:00" });
      assert.equal(self.status, fact ? 200 : 403, `свой факт режиссёра при факте ${fact ? "вкл" : "выкл"}`);
      assert.equal(other.status, 403, "чужой факт — нельзя");
      await m.prisma.pipeRoleFact.deleteMany({ where: { dept: DEPT, role: "director" } });
    }
    // P3-03: закрепление с будущего месяца в текущем не действует
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d2.assignId, promptAssignIds: [Mi, A], startsOn: "2027-01-01" })).status, 200);
    let q = await view(lead, D(2));
    assert.deepEqual(rowsOf(q, "director").map((r) => r.plan), [631, 315], "январское закрепление на декабрь не влияет");
    // закрепление с середины месяца — по датам: A уходит от Р1 к Р2 с 16.12 (12 из 23 р.д.)
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d1.assignId, promptAssignIds: [K], startsOn: D(16) })).status, 200);
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d2.assignId, promptAssignIds: [Mi, A], startsOn: D(16) })).status, 200);
    q = await view(lead, D(2));
    const [x1, x2] = rowsOf(q, "director").map((r) => r.plan);
    assert.equal(x1, Math.round((450 * 11) / 23) + 181, "Р1: A за 11 р.д. до 15.12 + K");
    assert.equal(x2, 315 + Math.round((450 * 12) / 23), "Р2: M + A за 12 р.д. с 16.12");
    assert.equal(x1 + x2, 946, "сумма долей = целому");
    const links = await m.prisma.pipeRoleLink.findMany({ where: { dept: DEPT, directorAssignId: d1.assignId, promptAssignId: A } });
    assert.equal(links.length, 1);
    assert.equal(links[0].endsOn, D(15), "прежнее закрепление закрыто днём раньше, не удалено");
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d1.assignId, promptAssignIds: [A], startsOn: "2026-12-40" })).status, 400, "неверная дата");
  });

  test("Q3 смена режиссёра посреди месяца (увольнение 16.12 + новый с 16.12): пул по датам, сумма = целому", async () => {
    const { lead, dirs } = await dec(2);
    await m.prisma.user.update({ where: { id: dirs[1].id }, data: { status: "dismissed", deletedAt: new Date("2026-12-16T10:00:00+06:00") } });
    const nd = await mkUser("newdir");
    assert.equal((await call(lead, { action: "assignRole", role: "director", userId: nd.id, startsOn: D(16) })).status, 200);
    let p = await view(lead);
    await addFact(lead, prRow(p, "alexander").assignId, D(1), "6:00");
    await confirmAll(lead);
    const who = (uid: string | null) => (uid === dirs[0].id ? "dir1" : uid === dirs[1].id ? "dir2" : "new");
    for (const [pool, want, total] of [["split", { dir1: 180, dir2: 86, new: 94 }, 360], ["shared", { dir1: 360, dir2: 172, new: 188 }, 360]] as const) {
      assert.ok((await m.set.saveRoleSettings({ dept: DEPT, actorId: "qa", today: D(2), input: { directorMode: "shared", directorPool: pool } })).ok);
      p = await view(lead);
      const g = group(p, "director");
      const got = Object.fromEntries(g.rows.map((r) => [who(r.userId), r.plan]));
      assert.deepEqual(got, want, `${pool}: доли по датам (11 р.д. до 15.12, 12 р.д. с 16.12)`);
      assert.equal(g.plan, total, "итог группы = пул (каждый день в отделе был режиссёр)");
      if (pool === "split") assert.equal(g.rows.reduce((s, r) => s + r.plan, 0), 360, "сумма долей = целому");
      assert.equal(g.rows.find((r) => who(r.userId) === "dir2")!.endsOn, D(15));
    }
  });

  test("Q4 права: сотрудник видит свои строки и общий % раздела; чужие строки, отсутствия, журнал — только лиду; без пайплайна — не видит", async () => {
    const { lead, A, Mi } = await dec(2);
    await m.prisma.userSuspension.create({ data: { userId: Mi.id, fromYmd: D(7), toYmd: D(11), reason: "qa", createdById: lead.id } });
    let pl = await view(lead);
    await addFact(lead, prRow(pl, "alexander").assignId, D(1), "2:00");
    await confirmAll(lead);
    pl = await view(lead);
    // как в LIVE: сотрудник Максарга в HR «Программирование», не в отделе с названием «Максарг»
    A.s = { ...A.s, departmentName: "Программирование", extraDeptNames: [] };
    const p = await view(A);
    const all = p.groups.flatMap((g) => g.rows);
    assert.ok(all.length >= 1 && all.every((r) => r.userId === A.id), "только свои строки");
    assert.ok(!all.some((r) => r.awayLabel && r.userId !== A.id), "чужих отстранений нет");
    assert.equal(p.audit.length, 0, "журнал — только лиду");
    assert.ok(pl.audit.length > 0, "лид журнал видит");
    assert.equal(p.fullView, false);
    assert.ok(p.nameSlots.every((s) => s.userName === null), "имена слотов — только лиду");
    for (const g of p.groups) {
      const gl = group(pl, g.role);
      assert.deepEqual([g.plan, g.fact, g.pct], [gl.plan, gl.fact, gl.pct], `общий % раздела «${g.label}» как у лида`);
    }
    assert.ok(rowsOf(pl, "prompt_director").some((r) => r.awayLabel), "лид отстранение видит");
    const exS = await m.exp.loadSalaryExport(A.s, DEPT, M);
    assert.ok(!exS.ok && exS.status === 403, "выгрузка для зарплат — 403");
    assert.equal((await call(A, { action: "closeMonth", month: M })).status, 403);
    assert.equal((await call(A, { action: "setRoleSettings", directorPool: "split" })).status, 403);
    // сотрудник отдела без пайплайна (Бухгалтерия) с prod.view
    const buh = await mkUser("buh", { departmentName: "Бухгалтерия" });
    assert.equal(await m.load.loadPipeRoles(buh.s, DEPT, D(10)), null, "план по ролям Максарга не виден");
    const exB = await m.exp.loadSalaryExport(buh.s, DEPT, M);
    assert.ok(!exB.ok && exB.status === 403);
    assert.equal((await call(buh, { action: "setFact", assignId: prRow(pl, "alexander").assignId, ymd: D(2), value: "1:00" })).status, 403);
    // доска пайплайна и план дня (userPipeDepts) — как на LIVE: запасной «все отделы» не трогали
    assert.deepEqual(m.board.userPipeDepts(buh.s), [...m.board.PIPE_DEPTS], "LIVE-доступ к доске не изменён");
    assert.deepEqual(m.board.rolePlanDepts(buh.s), [], "план по ролям — без запасного варианта");
    assert.deepEqual(m.board.rolePlanDepts(A.s), [], "HR «Программирование» сам по себе план по ролям не открывает");
    assert.ok(await m.load.canAccessRolePlan(A.s, await (await import("./pipe-day-server")).planActor(A.s), DEPT), "доступ — по назначению в роли / членству команды пайплайна");
  });

  test("Q5 закрытый месяц не меняется ни от чего: отпуск, увольнение (в т.ч. датой до месяца), смена пула, Holiday — всё из снимка", async () => {
    const { lead, A, Mi, Ar } = await dec(2);
    let p = await view(lead);
    await addFact(lead, prRow(p, "alexander").assignId, D(1), "8:00");
    await addFact(lead, prRow(p, "mikhail").assignId, D(1), "4:00");
    await confirmAll(lead);
    await addFact(lead, prRow(p, "kirill").assignId, D(2), "2:00");
    const snap = (q: RolePlanPayload) => JSON.stringify(q.groups.map((g) => [g.role, g.plan, g.fact, g.factPending, g.pct, g.rows.map((r) => [r.assignId, r.name, r.plan, r.fact, r.factPending, r.pct, r.startsOn, r.endsOn])]));
    assert.equal((await call(lead, { action: "closeMonth", month: M, confirmPending: true })).status, 200);
    const before = snap(await view(lead));
    const exB = await m.exp.loadSalaryExport(lead.s, DEPT, M);
    assert.ok(exB.ok);
    const mgr = await mkUser("mgr");
    await m.prisma.hrRequest.create({ data: { number: "Q-1", type: "vacation", title: "q", authorId: Ar.id, managerId: mgr.id, status: "accepted", payloadJson: JSON.stringify({ from: D(14), to: D(18) }) } });
    await m.prisma.user.update({ where: { id: Mi.id }, data: { status: "dismissed", deletedAt: new Date("2026-12-20T10:00:00+06:00") } });
    await m.set.saveRoleSettings({ dept: DEPT, actorId: "qa", today: "2027-01-10", input: { directorPool: "split" } });
    assert.equal(snap(await view(lead)), before, "отпуск/увольнение в месяце/смена пула — не поплыло");
    await m.prisma.user.update({ where: { id: A.id }, data: { status: "dismissed", deletedAt: new Date("2026-11-20T10:00:00+06:00") } });
    await addHoliday20261231();
    assert.equal(snap(await view(lead)), before, "увольнение датой ДО месяца и новый праздник — не поплыло");
    const exA = await m.exp.loadSalaryExport(lead.s, DEPT, M);
    assert.ok(exA.ok);
    if (exA.ok && exB.ok) {
      assert.equal(exA.data.rows.length, exB.data.rows.length, "состав строк выгрузки тот же");
      assert.deepEqual(exA.data.totals, exB.data.totals, "итоги выгрузки те же");
      assert.equal(exA.data.monthStatus, "закрыт");
    }
    // задним числом в закрытый месяц ничего не записать
    const nd = await mkUser("nd");
    assert.equal((await call(lead, { action: "assignRole", role: "director", userId: nd.id, startsOn: D(20) })).status, 403);
    const d1 = rowsOf(await view(lead), "director")[0];
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d1.assignId, promptAssignIds: [], startsOn: D(20) })).status, 403);
    assert.equal((await call(lead, { action: "setFact", assignId: prRow(p, "alexander").assignId, ymd: D(3), value: "1:00" })).status, 403);
    assert.equal((await call(lead, { action: "closeMonth", month: M })).status, 409);
  });

  test("Q6 экран = выгрузка: факт и % от подтверждённого, неподтверждённое отдельной колонкой; CSV = xlsx", async () => {
    const { lead } = await dec(2);
    const p = await view(lead);
    await addFact(lead, prRow(p, "alexander").assignId, D(1), "6:00");
    await confirmAll(lead);
    await addFact(lead, prRow(p, "alexander").assignId, D(2), "6:00");
    const q = await view(lead);
    const ra = prRow(q, "alexander");
    assert.deepEqual([ra.plan, ra.fact, ra.factPending, ra.pct], [1200, 360, 360, 30]);
    const ex = await m.exp.loadSalaryExport(lead.s, DEPT, M);
    assert.ok(ex.ok);
    if (!ex.ok) return;
    const data: import("./pipe-roles-export").SalaryExport = ex.data;
    for (const g of q.groups) {
      for (const r of g.rows.filter((x) => !x.unassigned && !x.pendingCrm)) {
        const er = data.rows.find((x) => x.role === r.role && x.employee === r.name && x.periodFrom <= (r.endsOn || "9999") );
        assert.ok(er, `строка ${r.name} есть в выгрузке`);
        assert.deepEqual([er!.plan, er!.factConfirmed, er!.factPending, er!.pct], [r.plan, r.factConfirmed, r.factPending, r.pct], `экран = выгрузка: ${r.name}`);
      }
      const t = data.totals.find((x) => x.role === g.role)!;
      assert.deepEqual([t.plan, t.factConfirmed, t.factPending, t.pct], [g.plan, g.fact ?? 0, g.factPending ?? 0, g.pct], `итог ${g.label}`);
    }
    const csv = m.exp.salaryExportCsv(ex.data).replace(/^\uFEFF/, "").trimEnd().split("\r\n").map((l) => l.split(";").map((c) => c.replace(/^"|"$/g, "").replace(/^'/, "")));
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await m.exp.salaryExportXlsx(ex.data)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Итог месяца")!;
    let diff = 0;
    ws.eachRow((row, i) => { for (let c = 1; c <= csv[0].length; c++) if (String(row.getCell(c).value ?? "") !== csv[i - 1][c - 1]) diff++; });
    assert.equal(ws.rowCount - 1, csv.length - 1);
    assert.equal(diff, 0, "CSV и xlsx совпадают по ячейкам");
  });

  test("P1-02 активное PipeRoleAssign, не HR-отдел: назначение с 16.12 даёт GET; свой факт — когда дата в периоде", async () => {
    const { lead } = await dec(2);
    await m.set.saveRoleSettings({ dept: DEPT, actorId: "qa", today: D(2), input: { directorFactEnabled: true } });
    const out = await mkUser("out", { departmentName: "Бухгалтерия" });
    assert.equal(await m.load.loadPipeRoles(out.s, DEPT, D(2)), null, "без роли —  нет плана");
    const before = prRow(await view(lead), "alexander");
    assert.equal((await call(out, { action: "setFact", assignId: before.assignId, ymd: D(2), value: "1:00" })).status, 403);
    assert.equal((await call(lead, { action: "assignRole", role: "director", userId: out.id, startsOn: D(16) })).status, 200);
    const p = await m.load.loadPipeRoles(out.s, DEPT, D(2));
    assert.ok(p, "GET после назначения с 16.12 доступен уже 02.12 (будущая открытая роль)");
    const mine = p!.groups.find((g) => g.role === "director")!.rows;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].userId, out.id);
    assert.equal(mine[0].startsOn, D(16));
    const leadView = await view(lead);
    for (const g of p!.groups) assert.equal(g.pct, group(leadView, g.role).pct, `общий % «${g.label}»`);
    assert.equal((await call(out, { action: "setFact", assignId: mine[0].assignId, ymd: D(2), value: "0:10" })).status, 400, "02.12 вне периода роли — не 403");
    const future = await call(out, { action: "setFact", assignId: mine[0].assignId, ymd: D(16), value: "0:10" });
    assert.equal(future.status, 403);
    assert.equal((future.json as { error?: string }).error, "Нельзя изменить факт", "запрет на будущий день, не «нет доступа к отделу»");
    const now = await mkUser("now", { departmentName: "Программирование" });
    assert.equal((await call(lead, { action: "assignRole", role: "director", userId: now.id, startsOn: D(1) })).status, 200);
    const pn = await m.load.loadPipeRoles(now.s, DEPT, D(2));
    const row = pn!.groups.find((g) => g.role === "director")!.rows.find((r) => r.userId === now.id)!;
    assert.equal((await call(now, { action: "setFact", assignId: row.assignId, ymd: D(2), value: "0:10" })).status, 200, "свой факт с даты начала роли");
    // закончившаяся роль (уже в прошлом относительно сегодня): месяц периода виден, более поздний — нет
    await m.prisma.pipeRoleAssign.update({ where: { id: row.assignId }, data: { startsOn: "2026-11-01", endsOn: "2026-11-20" } });
    assert.ok(await m.load.loadPipeRoles(now.s, DEPT, "2026-11-10"), "месяц, пересекающий закончившуюся роль, виден");
    assert.equal(await m.load.loadPipeRoles(now.s, DEPT, D(10)), null, "после окончания роли следующий месяц недоступен");
  });

  test("P3-04 закрепление ПР за новым режиссёром закрывает прежнее (endsOn = канун); сумма планов assigned ≤ пул", async () => {
    const { lead } = await dec(2);
    let p = await view(lead);
    await addFact(lead, prRow(p, "alexander").assignId, D(1), "7:30");
    await addFact(lead, prRow(p, "mikhail").assignId, D(1), "5:15");
    await confirmAll(lead);
    p = await view(lead);
    const [d1, d2] = rowsOf(p, "director");
    const A = prRow(p, "alexander").assignId, Mi = prRow(p, "mikhail").assignId;
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d1.assignId, promptAssignIds: [A, Mi], startsOn: D(1) })).status, 200);
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d2.assignId, promptAssignIds: [A], startsOn: D(16) })).status, 200);
    const ofA = await m.prisma.pipeRoleLink.findMany({ where: { dept: DEPT, promptAssignId: A }, orderBy: { startsOn: "asc" } });
    assert.equal(ofA.length, 2);
    assert.equal(ofA[0].directorAssignId, d1.assignId);
    assert.equal(ofA[0].endsOn, D(15), "прежнее закрепление закрыто днём раньше");
    assert.equal(ofA[1].directorAssignId, d2.assignId);
    assert.equal(ofA[1].startsOn, D(16));
    assert.equal(ofA[1].endsOn, null);
    assert.ok((await m.set.saveRoleSettings({ dept: DEPT, actorId: "qa", today: D(2), input: { directorMode: "assigned" } })).ok);
    const q = await view(lead);
    const plans = rowsOf(q, "director").map((r) => r.plan);
    const pool = 450 + 315;
    assert.equal(plans.reduce((a, b) => a + b, 0), pool, "сумма планов assigned не превышает пул (равна ему)");
    assert.equal(group(q, "director").plan, pool);
  });

  test("P3-05 замена слота в закрытом месяце — 403", async () => {
    const { lead, A } = await dec(2);
    assert.equal((await call(lead, { action: "closeMonth", month: M, confirmPending: true })).status, 200);
    const other = await mkUser("slot");
    const r = await call(lead, { action: "setRoleSettings", nameMap: { alexander: { userId: other.id, startsOn: D(20) } }, date: D(20) });
    assert.equal(r.status, 403, `ждали 403, получили ${r.status}: ${JSON.stringify(r.json)}`);
    void A;
  });


  test("V6-1 ориентир «возможный объём» у режиссёра = сумма планов ПР; план режиссёра и % не меняются; закрытый месяц — из снимка", async () => {
    const { lead, dirs } = await dec(2);
    let p = await view(lead);
    const sumPr = rowsOf(p, "prompt_director").filter((r) => !r.pendingCrm && !r.unassigned).reduce((a, r) => a + r.plan, 0);
    assert.equal(sumPr, 3 * 1200, "три ПР по 20:00");
    for (const d of rowsOf(p, "director")) {
      assert.equal(d.plan, 0, "факта ПР нет — план режиссёра 0:00");
      assert.equal(d.planLabel, "0:00");
      assert.equal(d.possibleQty, sumPr, "возможный объём = сумма планов ПР");
      assert.equal(d.possibleLabel, "60:00");
      assert.equal(d.pct, null, "на % ориентир не влияет");
    }
    for (const r of [...rowsOf(p, "prompt_director"), ...rowsOf(p, "concept_artist")]) assert.equal(r.possibleQty, undefined, "ориентир только у режиссёров");
    const dirPlanBefore = group(p, "director").plan;
    await addFact(lead, prRow(p, "alexander").assignId, D(1), "8:00");
    await confirmAll(lead);
    p = await view(lead);
    for (const d of rowsOf(p, "director")) {
      assert.equal(d.plan, 480, "план режиссёра = подтверждённый факт ПР");
      assert.equal(d.possibleQty, sumPr, "ориентир тот же");
    }
    assert.notEqual(group(p, "director").plan, dirPlanBefore);
    // режиссёр видит ориентир в своей строке
    const dirUser = dirs[0];
    const own = await m.load.loadPipeRoles(dirUser.s, DEPT, D(10));
    assert.ok(own, "режиссёр с ролью видит план");
    assert.equal(own!.groups.find((g) => g.role === "director")!.rows.find((r) => r.userId === dirUser.id)!.possibleLabel, "60:00");
    // закрытый месяц: ориентир из снимка не плывёт
    assert.equal((await call(lead, { action: "closeMonth", month: M, confirmPending: true })).status, 200);
    const closed = await view(lead);
    for (const d of rowsOf(closed, "director")) assert.equal(d.possibleQty, sumPr);
    await m.prisma.user.update({ where: { id: (await m.prisma.pipeRoleAssign.findFirst({ where: { dept: DEPT, stubKey: "kirill", endsOn: null } }))!.userId! }, data: { status: "dismissed", deletedAt: new Date("2026-12-20T10:00:00+06:00") } });
    const closed2 = await view(lead);
    for (const d of rowsOf(closed2, "director")) assert.equal(d.possibleQty, sumPr, "из снимка, увольнение не меняет");
  });

  test("п.3 B-1/B-3: «на подтверждении» — держатель вне fullView видит только свою роль (API/RSC-полезная нагрузка), в шапке дня — итог дня", async () => {
    const { lead, dirs, A, Mi, Ar } = await dec(2);
    let p = await view(lead);
    const conceptId = rowsOf(p, "concept_artist")[0].assignId;
    await addFact(lead, prRow(p, "alexander").assignId, D(1), "7:00"); // 420 с, A, другой день
    await addFact(lead, prRow(p, "alexander").assignId, D(2), "8:00"); // 480 с, A
    await addFact(lead, prRow(p, "mikhail").assignId, D(2), "9:30"); // 570 с, чужой ПР той же роли
    await addFact(lead, conceptId, D(2), "13"); // чужая роль
    // лид (fullView): итоги по ролям целиком; месяц и день различаются
    p = await view(lead, D(2));
    assert.equal(p.fullView, true);
    assert.equal(group(p, "prompt_director").factPending, 420 + 480 + 570);
    assert.equal(group(p, "prompt_director").factPendingDay, 480 + 570, "день = только D(2)");
    assert.equal(group(p, "concept_artist").factPending, 13);
    assert.equal(group(p, "concept_artist").factPendingDay, 13);
    assert.equal(pendingSummary(p.groups, "month").text, "Промт-режиссёр 24:30 · Концепт-художник 13");
    assert.equal(pendingSummary(p.groups, "day").text, "Промт-режиссёр 17:30 · Концепт-художник 13");
    const other = await view(lead, D(3));
    assert.equal(group(other, "prompt_director").factPendingDay, 0, "в другой день итога дня нет");
    assert.equal(pendingSummary(other.groups, "day").text, "нет");
    assert.equal(pendingSummary(other.groups, "month").text, "Промт-режиссёр 24:30 · Концепт-художник 13", "месяц тот же");
    // держатель ПР (A) вне fullView: тело ответа GET /api/prod/pipeline/roles = JSON.stringify(loadPipeRoles(...))
    const holder = await m.load.loadPipeRoles(A.s, DEPT, D(2));
    assert.ok(holder);
    assert.equal(holder!.fullView, false);
    const body = JSON.parse(JSON.stringify(holder)) as RolePlanPayload;
    const pr = body.groups.find((g) => g.role === "prompt_director")!;
    assert.equal(pr.factPending, 420 + 480, "своя роль: только свои строки, без Михаила");
    assert.equal(pr.factPendingDay, 480);
    assert.equal(pr.rows.length, 1);
    for (const role of ["director", "concept_artist"]) {
      const g = body.groups.find((x) => x.role === role)!;
      assert.equal(g.factPending, 0, `${role}: чужая роль — итога нет`);
      assert.equal(g.factPendingDay, 0);
      assert.equal(g.rows.length, 0);
    }
    const raw = JSON.stringify(body);
    for (const leaked of ['"factPending":1470', '"factPending":13', '"factPendingDay":1050', '"factPendingDay":13', '"qty":570']) assert.ok(!raw.includes(leaked), `в ответе holder не должно быть ${leaked}`);
    assert.deepEqual(body.pendingConfirm.map((c) => c.assignId), [prRow(p, "alexander").assignId, prRow(p, "alexander").assignId], "подтверждения — только свои");
    // держатель концепта: чужих итогов ПР нет
    const art = await m.load.loadPipeRoles(Ar.s, DEPT, D(2));
    assert.ok(art);
    assert.equal(art!.groups.find((g) => g.role === "concept_artist")!.factPending, 13);
    assert.equal(art!.groups.find((g) => g.role === "prompt_director")!.factPending, 0);
    assert.equal(art!.groups.find((g) => g.role === "prompt_director")!.factPendingDay, 0);
    // держатель роли режиссёра без своих фактов: везде 0
    const dir = await m.load.loadPipeRoles(dirs[0].s, DEPT, D(2));
    assert.ok(dir);
    for (const g of dir!.groups) { assert.equal(g.factPending, 0, g.role); assert.equal(g.factPendingDay, 0, g.role); }
    // шапка (PendingLine) сотруднику не показывается, даже если бы данные были
    void Mi;
    // маршрут отдаёт ровно то, что вернул loadPipeRoles (без доп. полей)
    const route = readFileSync(join(root, "src/app/api/prod/pipeline/roles/route.ts"), "utf8");
    assert.match(route, /const data = await loadPipeRoles\(session\.user, dept, sp\.get\("date"\)\);/);
    assert.match(route, /return NextResponse\.json\(data\);/);
  });

  test("B3 «возможный объём» в assigned = сумма планов только закреплённых ПР (слот без человека не входит); подпись это говорит; shared не изменился", async () => {
    const { lead } = await dec(2);
    let p = await view(lead);
    assert.equal(p.directorMode, "shared");
    const sumAll = rowsOf(p, "prompt_director").filter((r) => !r.pendingCrm && !r.unassigned).reduce((a, r) => a + r.plan, 0);
    assert.equal(sumAll, 3 * 1200, "три живых ПР по 20:00, слот «Денис» пуст и не входит");
    assert.ok(rowsOf(p, "prompt_director").some((r) => r.pendingCrm || r.unassigned), "пустой слот есть");
    for (const d of rowsOf(p, "director")) assert.equal(d.possibleQty, sumAll, "shared: сумма всех ПР");
    assert.equal(possibleTitle("shared"), "сумма планов всех ПР");
    assert.equal(possibleTitle("assigned"), "сумма планов закреплённых ПР");
    const [d1, d2] = rowsOf(p, "director");
    const A = prRow(p, "alexander").assignId, Mi = prRow(p, "mikhail").assignId, K = prRow(p, "kirill").assignId;
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d1.assignId, promptAssignIds: [A], startsOn: D(1) })).status, 200);
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d2.assignId, promptAssignIds: [Mi, K], startsOn: D(1) })).status, 200);
    assert.ok((await m.set.saveRoleSettings({ dept: DEPT, actorId: "qa", today: D(2), input: { directorMode: "assigned" } })).ok);
    p = await view(lead);
    assert.equal(p.directorMode, "assigned");
    const byId = new Map(rowsOf(p, "director").map((r) => [r.assignId, r]));
    assert.equal(byId.get(d1.assignId)!.possibleQty, 1200, "assigned: только закреплённый Александр");
    assert.equal(byId.get(d1.assignId)!.possibleLabel, "20:00");
    assert.equal(byId.get(d2.assignId)!.possibleQty, 2400, "assigned: Михаил + Кирилл");
    assert.ok(byId.get(d1.assignId)!.possibleQty! < sumAll, "не сумма всех ПР");
    assert.equal(possibleTitle(p.directorMode), "сумма планов закреплённых ПР", "assigned: подсказка про закреплённые");
    // план режиссёра и % не меняются подписью/ориентиром: без факта ПР план 0:00
    for (const d of rowsOf(p, "director")) { assert.equal(d.plan, 0); assert.equal(d.pct, null); }
  });

  test("B3 (QA P2): подсказка «возможный объём» в плане ДНЯ = possibleTitle режима, как в месяце (shared, split, assigned)", async () => {
    const { lead } = await dec(2);
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { DayRoles } = await import("../app/(office)/prod/pipeline/RolePlan");
    const p0 = await view(lead);
    const [d1, d2] = rowsOf(p0, "director");
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d1.assignId, promptAssignIds: [prRow(p0, "alexander").assignId], startsOn: D(1) })).status, 200);
    assert.equal((await call(lead, { action: "setLinks", directorAssignId: d2.assignId, promptAssignIds: [prRow(p0, "mikhail").assignId, prRow(p0, "kirill").assignId], startsOn: D(1) })).status, 200);
    const cases = [
      { input: { directorMode: "shared", directorPool: "shared" }, want: "сумма планов всех ПР" },
      { input: { directorMode: "shared", directorPool: "split" }, want: "сумма планов всех ПР" },
      { input: { directorMode: "assigned", directorPool: "shared" }, want: "сумма планов закреплённых ПР" },
    ] as const;
    for (const c of cases) {
      assert.ok((await m.set.saveRoleSettings({ dept: DEPT, actorId: "qa", today: D(2), input: c.input })).ok);
      const p = await view(lead, D(2));
      assert.equal(p.directorMode, c.input.directorMode);
      const html = renderToStaticMarkup(createElement(DayRoles, { data: p, act: async () => true }));
      const dirs = rowsOf(p, "director").filter((r) => r.possibleLabel && !r.pendingCrm && !r.unassigned);
      assert.equal(dirs.length, 2, `${c.input.directorMode}/${c.input.directorPool}: у обоих режиссёров есть ориентир`);
      for (const d of dirs) {
        const m1 = html.match(new RegExp(`<div title="([^"]*)" data-testid="director-possible-day-${d.assignId}"`));
        assert.ok(m1, `${c.input.directorMode}/${c.input.directorPool}: элемент дня есть`);
        assert.equal(m1![1], c.want, `${c.input.directorMode}/${c.input.directorPool}: подсказка дня`);
        assert.equal(m1![1], possibleTitle(p.directorMode), "как в месяце");
      }
      assert.ok(!html.includes("Сумма планов ПР. На % не влияет."), "старой зашитой подсказки нет");
    }
  });

  test("V6-2 админ, лид и pipeline.plan не теряют доступ при другом HR/доп. отделе; посторонний — нет", async () => {
    const { lead } = await dec(2);
    const admin = await mkUser("adm", { roleCode: "admin", departmentName: "Анимация" });
    admin.s = { ...admin.s, extraDeptNames: ["Производство", "3D"] };
    const pa = await m.load.loadPipeRoles(admin.s, DEPT, D(2));
    assert.ok(pa, "админ с HR «Анимация»+доп. видит maksarg");
    assert.equal(pa!.dept, "maksarg");
    assert.equal(pa!.fullView, true);
    const planner = await mkUser("pln", { departmentName: "Анимация" });
    planner.s = { ...planner.s, extraDeptNames: ["Производство"] };
    await m.prisma.pipeDayPlanner.create({ data: { dept: DEPT, userId: planner.id, createdById: lead.id } });
    const pl = await m.load.loadPipeRoles(planner.s, DEPT, D(2));
    assert.ok(pl, "лид (PipeDayPlanner) с чужим HR видит maksarg");
    assert.equal(pl!.dept, "maksarg");
    assert.equal(pl!.fullView, true);
    // pipeline.plan: право планирования отдела (доска) = как минимум просмотр. HR «Программирование» без доп. отделов даёт доску по всем отделам.
    const holder = await mkUser("pp", { departmentName: "Программирование", permissions: ["prod.view", "pipeline.plan"] });
    const pp = await m.load.loadPipeRoles(holder.s, DEPT, D(2));
    assert.ok(pp, "pipeline.plan + доступ к отделу плана дня — просмотр есть");
    assert.equal(pp!.dept, "maksarg");
    // тот же человек с доп. отделом «Производство»: доска только mult — прав на maksarg нет, подмены тоже
    const holderX = await mkUser("ppx", { departmentName: "Программирование", permissions: ["prod.view", "pipeline.plan"] });
    holderX.s = { ...holderX.s, extraDeptNames: ["Производство"] };
    assert.equal(await m.load.loadPipeRoles(holderX.s, DEPT, D(2)), null, "pipeline.plan только в mult — maksarg не открывает");
    const stranger = await mkUser("str2", { departmentName: "Анимация" });
    stranger.s = { ...stranger.s, extraDeptNames: ["Производство", "3D"] };
    assert.equal(await m.load.loadPipeRoles(stranger.s, DEPT, D(2)), null, "человек без роли и без прав — 403, не подмена на mult");
    const actor = await (await import("./pipe-day-server")).planActor(stranger.s);
    assert.equal(await m.load.resolveRolePlanDept(stranger.s, actor, "maksarg", D(2)), null);
  });

  test("N-01 / P1-02: HR или доп. отдел другого пайплайна не подменяет dept=maksarg; без роли — 403; уволенный с будущей ролью — нет доступа", async () => {
    const { lead } = await dec(2);
    await m.set.saveRoleSettings({ dept: DEPT, actorId: "qa", today: D(2), input: { directorFactEnabled: true } });
    const cases: [string, string, string[]][] = [
      ["prg", "Программирование", []],
      ["prgx", "Программирование", ["Производство"]],
      ["anim", "Анимация", []],
      ["smm", "SMM", []],
      ["buh", "Бухгалтерия", []],
    ];
    for (const [tag, hr, extra] of cases) {
      const u = await mkUser(tag, { departmentName: hr });
      u.s = { ...u.s, extraDeptNames: extra };
      assert.equal(await m.load.loadPipeRoles(u.s, DEPT, D(2)), null, `${hr}: без роли нет плана`);
      assert.equal((await call(u, { action: "setFact", assignId: "x", ymd: D(1), value: "5" })).status, 403);
      assert.equal((await call(lead, { action: "assignRole", role: "concept_artist", userId: u.id, startsOn: D(1) })).status, 200);
      const p = await m.load.loadPipeRoles(u.s, DEPT, D(2));
      assert.ok(p, `${hr}: GET после роли`);
      assert.equal(p!.dept, "maksarg", `${hr}: отдел не подменяется (получили ${p!.dept})`);
      const row = p!.groups.flatMap((g) => g.rows).find((r) => r.userId === u.id);
      assert.ok(row, `${hr}: своя строка`);
      assert.equal((await call(u, { action: "setFact", assignId: row!.assignId, ymd: D(1), value: "5" })).status, 200, `${hr}: свой факт`);
      if (extra.length) {
        const codes = (p!.depts || []).map((d) => d.code);
        assert.ok(codes.includes("maksarg"), `${hr}: в переключателе есть Максарг`);
      }
    }
    const stranger = await mkUser("str", { departmentName: "Анимация" });
    stranger.s = { ...stranger.s, extraDeptNames: ["SMM"] };
    assert.equal(await m.load.loadPipeRoles(stranger.s, DEPT, D(2)), null, "посторонний без роли — 403");
    assert.equal((await call(stranger, { action: "setFact", assignId: "x", ymd: D(1), value: "1" })).status, 403);

    // Увольнение: по User.deletedAt (канон плана месяца). Уволенный не входит в систему;
    // будущая роль не открывает GET/setFact; дни с даты увольнения на плане не считаются.
    const fired = await mkUser("fired", { departmentName: "Программирование" });
    fired.s = { ...fired.s, extraDeptNames: ["Производство"] };
    assert.equal((await call(lead, { action: "assignRole", role: "concept_artist", userId: fired.id, startsOn: "2027-01-01" })).status, 200);
    assert.ok(await m.load.loadPipeRoles(fired.s, DEPT, D(2)), "до увольнения будущая роль уже даёт GET");
    await m.prisma.user.update({ where: { id: fired.id }, data: { deletedAt: new Date("2026-12-02T06:00:00+06:00"), status: "dismissed" } });
    assert.equal(await m.load.loadPipeRoles(fired.s, DEPT, D(2)), null, "уволенный с будущей ролью — нет доступа");
    const leadView = await view(lead, D(2));
    const firedRow = leadView.groups.flatMap((g) => g.rows).find((r) => r.userId === fired.id);
    // роль с 2027-01-01, увольнение 02.12 — дней плана в декабре нет (и в январе тоже: endsEff = канун увольнения)
    if (firedRow) assert.equal(firedRow.plan, 0, "после увольнения будущая роль не даёт плана");
    const fact = await call(fired, { action: "setFact", assignId: "x", ymd: D(2), value: "1" });
    assert.equal(fact.status, 403, "уволенный не вносит факт");
  });

  test("B1 pipeline.plan в maksarg — только просмотр: нет выгрузки зарплат, админ-действий, чужих планов и фактов (API и права)", async () => {
    const { lead, A, Ar } = await dec(2);
    const p0 = await view(lead);
    const ca = rowsOf(p0, "concept_artist")[0];
    const alex = prRow(p0, "alexander");
    const dirAssign = rowsOf(p0, "director")[0];
    await addFact(lead, ca.assignId, D(1), "15");
    await addFact(lead, ca.assignId, D(2), "20");
    const fact = (await m.prisma.pipeRoleFact.findFirst({ where: { dept: DEPT, ymd: D(2) } }))!;
    assert.equal(fact.status, "submitted");
    // владелец pipeline.plan: HR «Программирование» (доска открыта по всем отделам), без роли и не планировщик
    const holder = await mkUser("pp", { departmentName: "Программирование", permissions: ["prod.view", "pipeline.plan"] });
    const pv = await m.load.loadPipeRoles(holder.s, DEPT, D(2));
    assert.ok(pv, "просмотр плана есть");
    assert.equal(pv!.dept, "maksarg");
    assert.equal(pv!.fullView, false, "не полный режим");
    assert.equal(pv!.canPlan, false);
    assert.equal(pv!.canClose, false);
    assert.equal(pv!.canUnlock, false);
    assert.deepEqual(pv!.audit, [], "журнал — лиду");
    assert.deepEqual(pv!.links, []);
    assert.deepEqual(pv!.nameMap, {});
    assert.deepEqual(pv!.assignCandidates, [], "список для назначения — лиду");
    assert.deepEqual(pv!.pendingConfirm, []);
    for (const g of pv!.groups) {
      assert.equal(g.rows.length, 0, "чужих строк нет");
      assert.equal(g.pct, group(p0, g.role).pct, "общий % виден");
    }
    const actor = await (await import("./pipe-day-server")).planActor(holder.s);
    const day = await import("./pipe-day");
    assert.equal(m.load.rolePlanFullView(holder.s, actor, DEPT), false);
    assert.equal(day.canPlanRoles(actor, DEPT), false);
    assert.equal(day.canPlan(actor, DEPT), true, "план дня по проектам: pipeline.plan как раньше");
    assert.equal(day.canPlan(actor, "mult"), true, "другие отделы не затронуты");
    const roles = await import("./pipe-roles");
    const foreign = { dept: DEPT, targetUserId: Ar.id, confirmed: false, locked: false, ymd: D(2), today: D(10) };
    assert.equal(roles.canSubmitRoleFact(actor, foreign), false, "чужой факт");
    assert.equal(roles.canConfirmRoleFact(actor, { dept: DEPT, locked: false }), false);
    assert.equal(roles.canCloseRoleMonth(actor, { dept: DEPT, locked: false }), false);
    // выгрузки зарплат
    const sx = await m.exp.loadSalaryExport(holder.s, DEPT, M);
    assert.equal(sx.ok, false);
    assert.equal(sx.ok === false && sx.status, 403, "выгрузка для зарплат — 403");
    assert.equal((await m.exp.loadSalaryExport(lead.s, DEPT, M)).ok, true, "лиду выгрузка доступна");
    // серверные действия — все 403, БД не меняется
    const snap = async () => JSON.stringify({
      assigns: await m.prisma.pipeRoleAssign.count(), norms: await m.prisma.pipeRoleNorm.count(), links: await m.prisma.pipeRoleLink.count(),
      settings: await m.prisma.pipeRoleSettings.findMany({ orderBy: { dept: "asc" } }),
      facts: (await m.prisma.pipeRoleFact.findMany({ orderBy: { id: "asc" } })).map((f) => [f.id, f.quantity, f.status]),
      locks: await m.prisma.pipeMonthLock.count(),
    });
    const before = await snap();
    const attempts: [string, Record<string, unknown>][] = [
      ["assignRole", { action: "assignRole", role: "concept_artist", userId: A.id, startsOn: D(5) }],
      ["setNorm", { action: "setNorm", role: "concept_artist", amount: 30, effectiveFrom: D(5) }],
      ["setRoleSettings", { action: "setRoleSettings", directorPool: "split", directorFactEnabled: true }],
      ["setRoleSettings nameMap", { action: "setRoleSettings", nameMap: { alexander: { userId: A.id, startsOn: D(1) } } }],
      ["setDirectorMode", { action: "setDirectorMode", directorMode: "assigned" }],
      ["setLinks", { action: "setLinks", directorAssignId: dirAssign.assignId, promptAssignIds: [alex.assignId], startsOn: D(5) }],
      ["confirmFact", { action: "confirmFact", factId: fact.id }],
      ["rejectFact", { action: "rejectFact", factId: fact.id }],
      ["closeMonth", { action: "closeMonth", month: M, confirmPending: true }],
      ["unlockMonth", { action: "unlockMonth", month: M }],
      ["setFact чужой концепт", { action: "setFact", assignId: ca.assignId, ymd: D(2), value: "99" }],
      ["setFact чужой ПР", { action: "setFact", assignId: alex.assignId, ymd: D(2), value: "9:00" }],
    ];
    for (const [name, body] of attempts) {
      const r = await call(holder, body);
      assert.equal(r.status, 403, `${name}: ${JSON.stringify(r.json)}`);
    }
    assert.equal(await snap(), before, "ни одна попытка ничего не записала");
    // свою строку владелец pipeline.plan ведёт как обычный сотрудник (роль назначил лид)
    assert.equal((await call(lead, { action: "assignRole", role: "concept_artist", userId: holder.id, startsOn: D(1) })).status, 200);
    const own = await m.load.loadPipeRoles(holder.s, DEPT, D(2));
    assert.equal(own!.fullView, false);
    const mine = rowsOf(own!, "concept_artist");
    assert.deepEqual(mine.map((r) => r.userId), [holder.id], "только своя строка");
    assert.equal((await call(holder, { action: "setFact", assignId: mine[0].assignId, ymd: D(2), value: "5" })).status, 200, "свой факт — можно");
    assert.equal((await call(holder, { action: "setFact", assignId: ca.assignId, ymd: D(2), value: "99" })).status, 403, "чужой — нельзя");
    // закрытый месяц: разблокировка — по-прежнему только админ
    assert.equal((await call(lead, { action: "closeMonth", month: M, confirmPending: true })).status, 200);
    assert.equal((await call(holder, { action: "unlockMonth", month: M })).status, 403);
    assert.equal((await m.prisma.pipeMonthLock.findFirst({ where: { dept: DEPT, month: M } }))!.unlockedAt, null);
    // планировщик отдела с тем же правом — полный режим как раньше
    const both = await mkUser("pb", { departmentName: "Программирование", permissions: ["prod.view", "pipeline.plan"] });
    await m.prisma.pipeDayPlanner.create({ data: { dept: DEPT, userId: both.id, createdById: lead.id } });
    const bv = await m.load.loadPipeRoles(both.s, DEPT, D(2));
    assert.equal(bv!.fullView, true);
    assert.equal(bv!.canPlan, true);
    assert.equal((await m.exp.loadSalaryExport(both.s, DEPT, M)).ok, true);
  });

});
