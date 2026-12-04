/**
 * План по ролям на временной БД (prisma db push): смена человека в слоте, увольнение, праздники и отстранения,
 * закрытый месяц (API-действия и флаги для UI), нулевой факт, округление, слот «Денис (ожидается)», экспорт для зарплат.
 * Проверяется поведение (что видит лид / что вернёт API), а не внутренности. Месяц 2026-11: 20 рабочих дней офиса (4 ноября — праздник).
 */
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./types";
import type { RolePlanPayload, RoleRow } from "./pipe-roles";

const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "vd-roles-db-"));
const db = join(dir, "test.db");
process.env.DATABASE_URL = `file:${db}`;

const M = "2026-11";
const D = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;

type Mods = {
  prisma: PrismaClient;
  load: typeof import("./pipe-roles-server");
  act: typeof import("./pipe-roles-actions");
  set: typeof import("./pipe-roles-settings");
  exp: typeof import("./pipe-roles-export");
  roles: typeof import("./pipe-roles");
};
let m: Mods;
let seq = 0;
let adminRoleId = "";
let empRoleId = "";

function sess(u: { id: string; login: string; roleCode: string }): SessionUser {
  return {
    id: u.id, login: u.login, lastName: "Тест", firstName: u.login, middleName: "", fullName: `Тест ${u.login}`, phone: "", email: "",
    roleId: "", roleCode: u.roleCode, roleName: u.roleCode, permissions: [], mustChangePassword: false, totpEnabled: true, totpOk: true,
    photoFileId: "", departmentId: null, departmentName: null, extraDeptIds: [], extraDeptNames: [], positionId: null, positionName: null,
    status: "active", prodScope: "",
  } as unknown as SessionUser;
}

async function mkUser(prefix: string, roleCode = "employee", extra: Record<string, unknown> = {}) {
  seq += 1;
  const login = `t.${prefix}${seq}`;
  const u = await m.prisma.user.create({
    data: { login, passwordHash: "x", lastName: `Т${prefix}${seq}`, firstName: "Тест", middleName: "", status: "active", mustChangePassword: false, totpEnabled: false, roleId: roleCode === "employee" ? empRoleId : adminRoleId, ...extra },
  });
  return { id: u.id, login, roleCode, s: sess({ id: u.id, login, roleCode }) };
}

async function resetDept(dept: string) {
  const p = m.prisma;
  await p.pipeRoleFact.deleteMany({ where: { dept } });
  await p.pipeRoleLink.deleteMany({ where: { dept } });
  await p.pipeRoleAssign.deleteMany({ where: { dept } });
  await p.pipeRoleNorm.deleteMany({ where: { dept } });
  await p.pipeRoleSettings.deleteMany({ where: { dept } });
  await p.pipeMonthLock.deleteMany({ where: { dept } });
  await p.pipeDayPlanner.deleteMany({ where: { dept } });
  await p.auditLog.deleteMany({ where: { entity: { startsWith: "PipeRole" } } });
}

async function setup(dept: string, opts: { directors?: number } = {}) {
  await resetDept(dept);
  const lead = await mkUser("lead");
  await m.prisma.pipeDayPlanner.create({ data: { dept, userId: lead.id, createdById: lead.id } });
  const dirs = [];
  for (let i = 0; i < (opts.directors ?? 0); i++) dirs.push(await mkUser("dir"));
  const r = await m.set.bootstrapRoles({
    dept, actorId: "system:test", effectiveFrom: "2026-01-01", promptMinutesPerMonth: 20, conceptPerWorkday: 17,
    people: dirs.map((d) => ({ role: "director" as const, userId: d.id, startsOn: "2026-01-01" })), stubs: [],
  });
  assert.ok(r.ok, "bootstrap");
  return { dept, lead, dirs };
}

const call = (u: { s: SessionUser }, dept: string, body: Record<string, unknown>) => m.act.runRoleAction(u.s, { dept, ...body });
async function view(u: { s: SessionUser }, dept: string, ymd = `${M}-10`): Promise<RolePlanPayload> {
  const p = await m.load.loadPipeRoles(u.s, dept, ymd);
  assert.ok(p, "план загружен");
  return p;
}
const rowsOf = (p: RolePlanPayload, role: string) => p.groups.find((g) => g.role === role)!.rows;
const slot = (p: RolePlanPayload, key: string) => rowsOf(p, "prompt_director").filter((r) => r.slotKey === key);
async function bind(dept: string, nameMap: Record<string, { userId: string; startsOn?: string }>, today = D(2)) {
  return m.set.saveRoleSettings({ dept, actorId: "system:test", today, input: { nameMap } });
}
async function addFact(u: { s: SessionUser }, dept: string, assignId: string, ymd: string, value: string) {
  const r = await call(u, dept, { action: "setFact", assignId, ymd, value });
  assert.equal(r.status, 200, `setFact ${ymd}: ${JSON.stringify(r.json)}`);
}
async function confirmAll(lead: { s: SessionUser }, dept: string) {
  const facts = await m.prisma.pipeRoleFact.findMany({ where: { dept, status: "submitted" } });
  for (const f of facts) assert.equal((await call(lead, dept, { action: "confirmFact", factId: f.id })).status, 200);
}

describe("план по ролям на БД", { concurrency: false }, () => {
  before(async () => {
    execSync("npx prisma db push --skip-generate --accept-data-loss", { cwd: root, env: { ...process.env, DATABASE_URL: `file:${db}` }, stdio: "pipe" });
    const { prisma } = await import("./prisma");
    m = {
      prisma,
      load: await import("./pipe-roles-server"),
      act: await import("./pipe-roles-actions"),
      set: await import("./pipe-roles-settings"),
      exp: await import("./pipe-roles-export"),
      roles: await import("./pipe-roles"),
    };
    adminRoleId = (await prisma.role.create({ data: { code: "admin", name: "Админ", permissions: "[]" } })).id;
    empRoleId = (await prisma.role.create({ data: { code: "employee", name: "Сотрудник", permissions: "[]" } })).id;
    const { refreshHolidays } = await import("./holidays");
    await refreshHolidays(true);
  });
  after(async () => {
    await m.prisma.$disconnect();
  });

  test("ноябрь 2026: праздник 4 ноября выпадает, полный месяц ПР = 20:00, концепт = 17×20", async () => {
    const { dept, lead } = await setup("mult");
    const a = await mkUser("pr");
    const c = await mkUser("cn");
    assert.ok((await bind(dept, { alexander: { userId: a.id, startsOn: "2026-11-01" } })).ok);
    await call(lead, dept, { action: "assignRole", role: "concept_artist", userId: c.id, startsOn: "2026-11-01" });
    const p = await view(lead, dept);
    assert.equal(slot(p, "alexander")[0].plan, 1200, "20:00 — праздник не делает день рабочим и не делит месяц на 21");
    assert.equal(rowsOf(p, "concept_artist")[0].plan, 17 * 20);
  });

  test("1) смена человека в слоте с 16 ноября: А — до 15-го, Б — с 16-го, в сумме ровно норма", async () => {
    const { dept, lead } = await setup("maksarg", { directors: 1 });
    const a = await mkUser("a");
    const b = await mkUser("b");
    assert.ok((await bind(dept, { alexander: { userId: a.id, startsOn: "2026-11-01" } }, D(2))).ok);
    const rowA = (await view(lead, dept))!;
    await addFact(lead, dept, slot(rowA, "alexander")[0].assignId, D(5), "0:30");
    const swap = await bind(dept, { alexander: { userId: b.id, startsOn: D(16) } }, D(14));
    assert.ok(swap.ok, JSON.stringify(swap));
    const p = await view(lead, dept);
    const rows = slot(p, "alexander");
    assert.equal(rows.length, 2, "история сохранена: две строки слота");
    const ra = rows.find((r) => r.userId === a.id)!;
    const rb = rows.find((r) => r.userId === b.id)!;
    assert.equal(ra.endsOn, D(15));
    assert.equal(ra.plan, 540, "А: 9 рабочих дней из 20 = 9:00");
    assert.equal(rb.startsOn, D(16));
    assert.equal(rb.plan, 660, "Б: 11 дней из 20 = 11:00");
    assert.equal(ra.plan + rb.plan, 1200, "ни секунды не потеряно");
    assert.equal(ra.factPending, 30, "факт А (ещё не подтверждён) остался у А");
    assert.equal(ra.fact, 0, "подтверждённого пока нет — основной факт 0, неподтверждённое отдельно");
    assert.equal(rb.fact, null);
    // Б не может получить факт за дни до закрепления, А — за дни после ухода
    const early = await call(lead, dept, { action: "setFact", assignId: rb.assignId, ymd: D(10), value: "0:10" });
    assert.equal(early.status, 400);
    const late = await call(lead, dept, { action: "setFact", assignId: ra.assignId, ymd: D(18), value: "0:10" });
    assert.equal(late.status, 400);
    assert.equal((await call(lead, dept, { action: "setFact", assignId: rb.assignId, ymd: D(17), value: "0:20" })).status, 200);
    // в пул режиссёра идут оба
    await confirmAll(lead, dept);
    const after = await view(lead, dept);
    assert.equal(rowsOf(after, "director")[0].plan, 50, "пул = 0:30 (А) + 0:20 (Б)");
  });

  test("1б) замену нельзя провести задним числом поверх факта прежнего сотрудника; снятие человека закрывает его строку", async () => {
    const { dept, lead } = await setup("smm");
    const a = await mkUser("a");
    const b = await mkUser("b");
    assert.ok((await bind(dept, { mikhail: { userId: a.id, startsOn: "2026-11-01" } })).ok);
    const row = slot(await view(lead, dept), "mikhail")[0];
    await addFact(lead, dept, row.assignId, D(12), "0:15");
    const bad = await bind(dept, { mikhail: { userId: b.id, startsOn: D(10) } }, D(14));
    assert.equal(bad.ok, false, "факт А за 12-е попадает в период Б");
    const ok = await bind(dept, {}, D(14));
    assert.ok(ok.ok);
    const p = await view(lead, dept);
    const rows = slot(p, "mikhail");
    assert.equal(rows.find((r) => r.userId === a.id)!.endsOn, D(14), "А работает по день снятия включительно");
    assert.ok(rows.find((r) => !r.endsOn)!.unassigned, "слот снова «не назначено»");
    assert.equal(rows.find((r) => r.userId === a.id)!.factPending, 15);
  });

  test("2) увольнение в середине месяца: план считается до дня перед увольнением (как в плане месяца)", async () => {
    const { dept, lead } = await setup("events");
    const u = await mkUser("fired", "employee", { status: "dismissed", deletedAt: new Date("2026-11-17T12:00:00+06:00") });
    await m.prisma.pipeRoleAssign.create({ data: { dept, role: "prompt_director", userId: u.id, startsOn: "2026-11-01", createdById: lead.id } });
    const full = await mkUser("full");
    await m.prisma.pipeRoleAssign.create({ data: { dept, role: "prompt_director", userId: full.id, startsOn: "2026-11-01", createdById: lead.id } });
    const p = await view(lead, dept);
    const r = rowsOf(p, "prompt_director");
    assert.equal(r.find((x) => x.userId === u.id)!.plan, 600, "10 рабочих дней (2–16 ноября, без 4-го) из 20 = 10:00");
    assert.equal(r.find((x) => x.userId === u.id)!.endsOn, D(16));
    assert.equal(r.find((x) => x.userId === full.id)!.plan, 1200);
    // ушедший до начала месяца в месяце не показывается
    const dec = await view(lead, dept, "2026-12-10");
    assert.equal(rowsOf(dec, "prompt_director").some((x) => x.userId === u.id), false);
  });

  test("2б) режиссёр, уволенный до месяца, не берёт долю пула при split", async () => {
    const { dept, lead, dirs } = await setup("maksarg", { directors: 2 });
    await m.prisma.user.update({ where: { id: dirs[1].id }, data: { status: "dismissed", deletedAt: new Date("2026-10-20T12:00:00+06:00") } });
    await m.set.saveRoleSettings({ dept, actorId: "s", today: D(2), input: { directorPool: "split" } });
    const a = await mkUser("a");
    assert.ok((await bind(dept, { alexander: { userId: a.id, startsOn: "2026-11-01" } })).ok);
    const row = slot(await view(lead, dept), "alexander")[0];
    await addFact(lead, dept, row.assignId, D(5), "1:25");
    await confirmAll(lead, dept);
    const p = await view(lead, dept);
    const dr = rowsOf(p, "director");
    assert.equal(dr.length, 1, "ушедший режиссёр не показывается");
    assert.equal(dr[0].plan, 85, "весь пул остаётся живому режиссёру");
  });

  test("3) праздники и отстранения/отпуск/больничный как в табеле: выпадают из дней сотрудника", async () => {
    const { dept, lead } = await setup("mult");
    const p1 = await mkUser("pr");
    const p2 = await mkUser("pr");
    const cn = await mkUser("cn");
    assert.ok((await bind(dept, { alexander: { userId: p1.id, startsOn: "2026-11-01" }, mikhail: { userId: p2.id, startsOn: "2026-11-01" } })).ok);
    await call(lead, dept, { action: "assignRole", role: "concept_artist", userId: cn.id, startsOn: "2026-11-01" });
    await m.prisma.userSuspension.create({ data: { userId: p1.id, fromYmd: D(9), toYmd: D(13), reason: "т", createdById: lead.id } });
    const mgr = await mkUser("mgr");
    await m.prisma.hrRequest.create({ data: { number: "T-1", type: "sick", title: "т", authorId: p2.id, managerId: mgr.id, status: "accepted", payloadJson: JSON.stringify({ from: D(23), to: D(25) }) } });
    await m.prisma.hrRequest.create({ data: { number: "T-2", type: "vacation", title: "т", authorId: cn.id, managerId: mgr.id, status: "accepted", payloadJson: JSON.stringify({ from: D(9), to: D(13) }) } });
    // отклонённая заявка не считается
    await m.prisma.hrRequest.create({ data: { number: "T-3", type: "sick", title: "т", authorId: p1.id, managerId: mgr.id, status: "rejected", payloadJson: JSON.stringify({ from: D(2), to: D(6) }) } });
    const p = await view(lead, dept);
    assert.equal(slot(p, "alexander")[0].plan, 900, "отстранение 9–13: 15 из 20 дней = 15:00");
    assert.equal(slot(p, "mikhail")[0].plan, 1020, "больничный 23–25: 17 из 20 дней = 17:00");
    assert.equal(rowsOf(p, "concept_artist")[0].plan, 17 * 15, "отпуск 9–13: 15 рабочих дней × 17");
  });

  test("4) закрытый месяц: API не даёт править факт/подтверждение/нормы/назначения/повторное закрытие; админ снимает с аудитом", async () => {
    const { dept, lead } = await setup("smm");
    const admin = await mkUser("adm", "admin");
    const worker = await mkUser("w");
    const a = await mkUser("a");
    assert.ok((await bind(dept, { alexander: { userId: a.id, startsOn: "2026-11-01" } })).ok);
    const row = slot(await view(lead, dept), "alexander")[0];
    await addFact(lead, dept, row.assignId, D(5), "0:40");
    await addFact(lead, dept, row.assignId, D(6), "0:10");
    const fact = (await m.prisma.pipeRoleFact.findFirst({ where: { dept, ymd: D(5) } }))!;
    assert.equal((await call(lead, dept, { action: "confirmFact", factId: fact.id })).status, 200);
    // закрытие с неподтверждённым требует явного согласия
    const refuse = await call(lead, dept, { action: "closeMonth", month: M });
    assert.equal(refuse.status, 409);
    assert.equal((await call(lead, dept, { action: "closeMonth", month: M, confirmPending: true })).status, 200);
    const closed = await view(lead, dept);
    assert.equal(closed.locked, true);
    const planAtClose = slot(closed, "alexander")[0].plan;
    // UI-флаги: ничего нельзя ни внести, ни подтвердить, ни закрыть повторно; снять может только админ
    const r = slot(closed, "alexander")[0];
    assert.equal(r.canSubmit, false);
    assert.equal(r.canConfirm, false);
    assert.equal(closed.canClose, false);
    assert.equal(closed.canUnlock, false, "лид без роли админа не снимает закрытие");
    assert.equal((await view(admin, dept)).canUnlock, true);
    // API
    assert.equal((await call(lead, dept, { action: "setFact", assignId: row.assignId, ymd: D(5), value: "9:00" })).status, 403);
    assert.equal((await call(lead, dept, { action: "setFact", assignId: row.assignId, ymd: D(9), value: "0:05" })).status, 403);
    assert.equal((await call(lead, dept, { action: "setFact", assignId: row.assignId, ymd: D(6), value: "" })).status, 403, "удаление факта тоже запрещено");
    const pending = (await m.prisma.pipeRoleFact.findFirst({ where: { dept, ymd: D(6) } }))!;
    assert.equal((await call(lead, dept, { action: "confirmFact", factId: pending.id })).status, 403);
    assert.equal((await call(lead, dept, { action: "rejectFact", factId: fact.id })).status, 403);
    assert.equal((await call(lead, dept, { action: "closeMonth", month: M, confirmPending: true })).status, 409, "повторное закрытие не перезаписывает снимок");
    assert.equal((await call(lead, dept, { action: "assignRole", role: "concept_artist", userId: worker.id, startsOn: D(10) })).status, 403);
    assert.equal((await call(lead, dept, { action: "setNorm", role: "prompt_director", effectiveFrom: D(10), amount: 40 })).status, 403);
    const slotChange = await bind(dept, { alexander: { userId: worker.id, startsOn: D(20) } }, D(25));
    assert.equal(slotChange.ok, false, "замена человека с датой в закрытом месяце запрещена");
    const after = await view(lead, dept);
    assert.equal(slot(after, "alexander")[0].plan, planAtClose, "суммы закрытого месяца не изменились");
    assert.equal((await m.prisma.pipeRoleFact.count({ where: { dept } })), 2);
    // снять закрытие: лид нельзя, админ можно и это в аудите
    assert.equal((await call(lead, dept, { action: "unlockMonth", month: M })).status, 403);
    assert.equal((await call(admin, dept, { action: "unlockMonth", month: M })).status, 200);
    const unlock = await m.prisma.auditLog.findFirst({ where: { action: "piperole.month.unlock" } });
    assert.ok(unlock && unlock.userId === admin.id, "снятие закрытия записано в аудит");
    // после снятия правка возможна и пишет was/became в аудит
    assert.equal((await call(lead, dept, { action: "setFact", assignId: row.assignId, ymd: D(6), value: "0:12" })).status, 200);
    const fs = await m.prisma.auditLog.findMany({ where: { action: "piperole.fact.set" }, orderBy: { createdAt: "desc" }, take: 1 });
    assert.match(fs[0].details, /"was":\{"quantity":10/);
    assert.match(fs[0].details, /"became":12/);
    // и видно в журнале плана
    const audited = (await view(lead, dept)).audit.map((x) => x.action);
    assert.ok(audited.includes("piperole.month.unlock"), "снятие закрытия видно в журнале экрана");
  });

  test("5) округление: split делит без потери секунды, 3 режиссёра, сумма слотов = норме", async () => {
    const { dept, lead } = await setup("events", { directors: 3 });
    await m.set.saveRoleSettings({ dept, actorId: "s", today: D(2), input: { directorPool: "split" } });
    const a = await mkUser("a");
    assert.ok((await bind(dept, { alexander: { userId: a.id, startsOn: "2026-11-01" } })).ok);
    const row = slot(await view(lead, dept), "alexander")[0];
    await addFact(lead, dept, row.assignId, D(5), "1:40");
    await confirmAll(lead, dept);
    const p = await view(lead, dept);
    const plans = rowsOf(p, "director").map((r) => r.plan).sort((x, y) => x - y);
    assert.deepEqual(plans, [33, 33, 34]);
    assert.equal(plans.reduce((s, x) => s + x, 0), 100);
    assert.equal(p.groups.find((g) => g.role === "director")!.plan, 100, "шапка = пул, ни секунды не потеряно");
  });

  test("6) нулевой факт ПР: режиссёры получают план 0, проценты без деления на ноль и NaN", async () => {
    const { dept, lead } = await setup("mult", { directors: 2 });
    const a = await mkUser("a");
    assert.ok((await bind(dept, { alexander: { userId: a.id, startsOn: "2026-11-01" } })).ok);
    await m.set.saveRoleSettings({ dept, actorId: "s", today: D(2), input: { directorFactEnabled: true, directorPool: "split" } });
    const row = slot(await view(lead, dept), "alexander")[0];
    await addFact(lead, dept, row.assignId, D(5), "0:00");
    await confirmAll(lead, dept);
    const p = await view(lead, dept);
    for (const r of rowsOf(p, "director")) {
      assert.equal(r.plan, 0);
      assert.equal(r.pct, null, "плана нет — процента нет");
      assert.ok(Number.isFinite(r.plan));
    }
    const g = p.groups.find((x) => x.role === "director")!;
    assert.equal(g.plan, 0);
    assert.equal(g.pct, null);
    assert.equal(slot(p, "alexander")[0].pct, 0, "у ПР план есть, факт 0 → 0%");
    // режиссёр внёс свой факт при нулевом плане — «сверх плана», без NaN
    const d1 = rowsOf(p, "director")[0];
    await addFact(lead, dept, d1.assignId, D(6), "0:10");
    const p2 = await view(lead, dept);
    let d2 = rowsOf(p2, "director")[0];
    assert.equal(d2.pct, null);
    assert.equal(d2.factPending, 10, "не подтверждено — отдельной пометкой");
    await confirmAll(lead, dept);
    d2 = rowsOf(await view(lead, dept), "director")[0];
    assert.equal(d2.pct, null);
    assert.equal(d2.tone, "extra", "подтверждённый факт при нулевом плане — «сверх плана», без NaN");
    // экспорт при нуле
    const ex = await m.exp.loadSalaryExport(lead.s, dept, M);
    assert.ok(ex.ok);
    if (ex.ok) {
      for (const r of ex.data.rows.filter((x) => x.role === "director")) assert.equal(r.pct, null);
      assert.ok(!m.exp.salaryExportCsv(ex.data).includes("NaN"));
      assert.ok(!m.exp.salaryExportCsv(ex.data).includes("Infinity"));
    }
  });

  test("Денис (ожидается): пустой слот вне пула; закрепляется с даты — доля с неё; до даты факт нельзя", async () => {
    const { dept, lead } = await setup("maksarg", { directors: 1 });
    const p0 = await view(lead, dept);
    const den = slot(p0, "denis")[0];
    assert.equal(den.name, "Денис (ожидается)");
    assert.equal(den.unassigned, true);
    assert.equal(den.canSubmit, false);
    assert.equal(den.plan, 0);
    assert.equal(den.planLabel, "—");
    assert.equal(p0.groups.find((g) => g.role === "prompt_director")!.plan, 0, "в плане роли его нет");
    const dn = await mkUser("denis");
    assert.ok((await bind(dept, { denis: { userId: dn.id, startsOn: D(16) } }, D(12))).ok);
    const p = await view(lead, dept);
    const d = slot(p, "denis")[0];
    assert.equal(d.userId, dn.id);
    assert.equal(d.plan, 660, "с 16 ноября: 11 из 20 рабочих дней = 11:00");
    assert.equal((await call(lead, dept, { action: "setFact", assignId: d.assignId, ymd: D(10), value: "0:30" })).status, 400, "до даты закрепления факта нет");
    await addFact(lead, dept, d.assignId, D(17), "0:30");
    await confirmAll(lead, dept);
    assert.equal(rowsOf(await view(lead, dept), "director")[0].plan, 30, "после закрепления его факт идёт в пул");
  });

  test("экспорт для зарплат: права, суммы, период в слоте, кто подтвердил, статус месяца, CSV и xlsx совпадают", async () => {
    const { dept, lead, dirs } = await setup("events", { directors: 1 });
    const admin = await mkUser("adm", "admin");
    const outsider = await mkUser("out");
    const a = await mkUser("a");
    const b = await mkUser("b");
    const cn = await mkUser("cn");
    assert.ok((await bind(dept, { alexander: { userId: a.id, startsOn: "2026-11-01" } })).ok);
    await call(lead, dept, { action: "assignRole", role: "concept_artist", userId: cn.id, startsOn: "2026-11-01" });
    const ra = slot(await view(lead, dept), "alexander")[0];
    await addFact(lead, dept, ra.assignId, D(5), "0:40");
    assert.ok((await bind(dept, { alexander: { userId: b.id, startsOn: D(16) } }, D(14))).ok);
    const rb = slot(await view(lead, dept), "alexander").find((r) => r.userId === b.id)!;
    await addFact(lead, dept, rb.assignId, D(17), "0:20");
    const cr = rowsOf(await view(lead, dept), "concept_artist")[0];
    await addFact(lead, dept, cr.assignId, D(5), "150");
    await confirmAll(lead, dept);
    // права
    const deny = await m.exp.loadSalaryExport(outsider.s, dept, M);
    assert.equal(deny.ok, false);
    if (!deny.ok) assert.equal(deny.status, 403);
    assert.equal((await m.exp.loadSalaryExport(admin.s, dept, M)).ok, true);
    const lr = await m.exp.loadSalaryExport(lead.s, dept, M);
    assert.ok(lr.ok);
    if (!lr.ok) return;
    const data = lr.data;
    assert.equal(data.monthStatus, "открыт");
    const pr = data.rows.filter((r) => r.role === "prompt_director");
    assert.equal(pr.length, 2, "не назначенные слоты не в выгрузке");
    const exA = pr.find((r) => r.employee.includes(a.login.slice(2)) || r.periodTo === D(15))!;
    const exB = pr.find((r) => r.periodFrom === D(16))!;
    assert.equal(exA.periodFrom, D(1));
    assert.equal(exA.periodTo, D(15));
    assert.equal(exA.slot, "Александр");
    assert.equal(exA.plan, 540);
    assert.equal(exA.factConfirmed, 40);
    assert.equal(exA.pct, Math.round((40 / 540) * 100));
    assert.equal(exB.plan, 660);
    assert.equal(exB.factConfirmed, 20);
    assert.equal(exA.plan + exB.plan, 1200, "суммы планов слота = норме");
    assert.ok(exA.confirmedBy.length > 0 && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(exA.confirmedAt));
    const tot = data.totals.find((t) => t.role === "prompt_director")!;
    assert.equal(tot.plan, 1200);
    assert.equal(tot.factConfirmed, 60);
    const con = data.rows.find((r) => r.role === "concept_artist")!;
    assert.equal(con.plan, 340);
    assert.equal(con.factConfirmed, 150);
    assert.equal(con.unit, "шт");
    const dir = data.rows.find((r) => r.role === "director")!;
    assert.equal(dir.plan, 60, "режиссёр = подтверждённый факт ПР");
    assert.ok(dir.note.includes("общий пул"));
    void dirs;
    // CSV: BOM, «;», CRLF, число строк = заголовок + строки
    const csv = m.exp.salaryExportCsv(data);
    assert.ok(csv.startsWith("\uFEFF"));
    const lines = csv.trimEnd().split("\r\n");
    assert.equal(lines.length, data.rows.length + 1);
    assert.ok(lines[0].includes(";") && lines[0].includes("Кто подтвердил"));
    // xlsx читается и суммы те же
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await m.exp.salaryExportXlsx(data)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Итог месяца")!;
    let planSum = 0;
    ws.eachRow((row, i) => { if (i > 1 && String(row.getCell(2).value) === "Промт-режиссёр") planSum += Number(row.getCell(7).value); });
    assert.equal(planSum, 1200);
    const tw = wb.getWorksheet("Итоги по ролям")!;
    assert.equal(tw.rowCount, data.totals.length + 1);
    // закрытый месяц → статус «закрыт», суммы те же
    assert.equal((await call(lead, dept, { action: "closeMonth", month: M, confirmPending: true })).status, 200);
    const closed = await m.exp.loadSalaryExport(lead.s, dept, M);
    assert.ok(closed.ok);
    if (closed.ok) {
      assert.equal(closed.data.monthStatus, "закрыт");
      assert.ok(closed.data.rows.every((r) => r.monthStatus === "закрыт"));
      assert.equal(closed.data.totals.find((t) => t.role === "prompt_director")!.plan, 1200);
    }
  });
});

void ({} as RoleRow);
