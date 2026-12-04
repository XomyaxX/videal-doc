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
const dir = mkdtempSync(join(tmpdir(), "vd-qa-r4-"));
const db = join(dir, "test.db");
process.env.DATABASE_URL = `file:${db}`;

const M = "2026-12";
const D = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;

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

describe("QA maksarg v2", { concurrency: false }, () => {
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



  const J = (x: unknown) => JSON.stringify(x);
  const sessD = (u: { id: string; login: string }, dept: string) => ({ ...sess({ id: u.id, login: u.login, roleCode: "employee" }), permissions: ["prod.view"], departmentName: dept, extraDeptNames: [] } as unknown as SessionUser);
  async function base() {
    const s = await setup("maksarg", { directors: 2 });
    const A = await mkUser("alex"), Mi = await mkUser("mikh");
    assert.ok((await bind("maksarg", { alexander: { userId: A.id, startsOn: "2026-12-01" }, mikhail: { userId: Mi.id, startsOn: "2026-12-01" } }, D(1))).ok);
    return { ...s, A, Mi };
  }
  const gtot = (p: RolePlanPayload) => J(p.groups.map((g) => [g.role, g.plan, g.fact, g.rows.length]));

  test("R4-1 держатель роли из чужого HR-отдела (Бухгалтерия): доступ по PipeRoleAssign", async () => {
    const { lead } = await base();
    const buh = await mkUser("buh"); const bs = { s: sessD(buh, "Бухгалтерия") };
    const nobody = await mkUser("nobody"); const ns = { s: sessD(nobody, "Бухгалтерия") };
    const get = async (u: { s: SessionUser }, d: string) => { const p = await m.load.loadPipeRoles(u.s, "maksarg", d); return p ? "200" : "null(403)"; };
    console.log("R4|нет роли GET dec/nov/jan:", await get(ns, D(2)), await get(ns, "2026-11-10"), await get(ns, "2027-01-10"));
    // роль на будущее (с 2027-02-01)
    await m.prisma.pipeRoleAssign.create({ data: { dept: "maksarg", role: "director", userId: buh.id, startsOn: "2027-02-01", createdById: lead.id } });
    const pf = await m.load.loadPipeRoles(bs.s, "maksarg", D(2));
    console.log("R4|роль на будущее: GET dec:", pf ? "200" : "403", "своих строк:", pf ? pf.groups.flatMap((g) => g.rows).filter((r) => r.userId === buh.id).length : "-", "чужих:", pf ? pf.groups.flatMap((g) => g.rows).filter((r) => r.userId && r.userId !== buh.id).length : "-", "fullView:", pf?.fullView, "audit:", pf?.audit.length);
    // действующая роль с 2026-11-10 (режиссёр, факт вкл)
    await m.set.saveRoleSettings({ dept: "maksarg", actorId: "s", today: D(2), input: { directorFactEnabled: true } });
    const ass = await call(lead, "maksarg", { action: "assignRole", role: "director", userId: buh.id, startsOn: "2026-11-10" });
    assert.equal(ass.status, 200);
    const mine = (await view(lead, "maksarg", "2026-11-20")).groups.find((g) => g.role === "director")!.rows.find((r) => r.userId === buh.id && r.startsOn === "2026-11-10")!;
    const sf = (ymd: string, v = "1:00") => call(bs, "maksarg", { action: "setFact", assignId: mine.assignId, ymd, value: v }).then((r) => r.status);
    console.log("R4|setFact в периоде 12.11:", await sf("2026-11-12"), "| до начала роли 05.11:", await sf("2026-11-05"), "| будущее 20.12:", await sf(D(20)), "| завтра 03.12:", await sf(D(3)));
    const exs = await m.exp.loadSalaryExport(bs.s, "maksarg", "2026-11");
    const own = await m.load.loadPipeRoles(bs.s, "maksarg", "2026-11-20");
    console.log("R4|экспорт держателя:", exs.ok ? 200 : (exs as { status: number }).status, "| close:", (await call(bs, "maksarg", { action: "closeMonth", month: "2026-11" })).status, "| settings:", (await call(bs, "maksarg", { action: "setRoleSettings", directorPool: "shared" })).status, "| чужой факт:", (await call(bs, "maksarg", { action: "setFact", assignId: slot((await view(lead, "maksarg", D(2))), "alexander")[0].assignId, ymd: D(1), value: "1:00" })).status);
    console.log("R4|свои строки в ноябре:", own ? own.groups.flatMap((g) => g.rows).map((r) => r.userId === buh.id ? "своя" : "ЧУЖАЯ").join(",") : "-");
    // закрытие ноября лидом → факт в закрытом месяце
    assert.equal((await call(lead, "maksarg", { action: "closeMonth", month: "2026-11", confirmPending: true })).status, 200);
    console.log("R4|setFact в закрытом ноябре:", await sf("2026-11-13"));
    // закончившаяся роль: Окт 5–20
    const ended = await mkUser("ended"); const es = { s: sessD(ended, "Бухгалтерия") };
    await m.prisma.pipeRoleAssign.create({ data: { dept: "maksarg", role: "prompt_director", userId: ended.id, startsOn: "2026-10-05", endsOn: "2026-10-20", createdById: lead.id } });
    console.log("R4|закончившаяся роль 05–20.10: GET окт/сен/ноя/дек/default:", await get(es, "2026-10-10"), await get(es, "2026-09-10"), await get(es, "2026-11-10"), await get(es, D(2)), await get(es, ""));
    await m.prisma.pipeRoleAssign.create({ data: { dept: "maksarg", role: "prompt_director", userId: ended.id, startsOn: "2026-12-01", endsOn: "2026-12-01", createdById: lead.id } });
    console.log("R4|роль закончилась вчера (01.12; сегодня 02.12): GET дек/янв/окт:", await get(es, D(2)), await get(es, "2027-01-10"), await get(es, "2026-10-10"));
  });

  test("R4-2 закрытый месяц и строки, добавленные ПОСЛЕ закрытия назначением из прошлого месяца", async () => {
    const { lead } = await base();
    const a = (await view(lead, "maksarg")); await addFact(lead, "maksarg", slot(a, "alexander")[0].assignId, D(1), "7:30"); await confirmAll(lead, "maksarg");
    assert.equal((await call(lead, "maksarg", { action: "closeMonth", month: M })).status, 200);
    const before = gtot(await view(lead, "maksarg"));
    const nu = await mkUser("late");
    const r1 = await call(lead, "maksarg", { action: "assignRole", role: "concept_artist", userId: nu.id, startsOn: "2026-11-10" });
    const after1 = gtot(await view(lead, "maksarg"));
    console.log("R4|assignRole концепт с 10.11 (ноябрь открыт) после закрытия декабря:", r1.status, "декабрь до:", before, "после:", after1, before === after1 ? "НЕ ПОПЛЫЛО" : "ПОПЛЫЛО");
    const nu2 = await mkUser("late2");
    const r2 = await m.set.saveRoleSettings({ dept: "maksarg", actorId: "s", today: D(2), input: { nameMap: { alexander: { userId: nu2.id, startsOn: "2026-11-20" }, mikhail: (await view(lead, "maksarg")).nameMap.mikhail } } });
    const p3 = await view(lead, "maksarg");
    console.log("R4|замена слота Александр с 20.11 после закрытия декабря:", J(r2).slice(0, 120), "декабрь:", gtot(p3), gtot(p3) === before ? "НЕ ПОПЛЫЛО" : "ПОПЛЫЛО");
  });

  test("R4-3 держатель роли, у которого HR-отдел или доп. отдел совпал с другим отделом пайплайна", async () => {
    const { lead } = await base();
    const mkh = async (tag: string, dept: string, extra: string[]) => {
      const u = await mkUser(tag);
      const s = { ...sess({ id: u.id, login: u.login, roleCode: "employee" }), permissions: ["prod.view"], departmentName: dept, extraDeptNames: extra } as unknown as SessionUser;
      await m.prisma.pipeRoleAssign.create({ data: { dept: "maksarg", role: "concept_artist", userId: u.id, startsOn: "2026-12-01", createdById: lead.id } });
      return { u, s };
    };
    for (const [tag, dept, extra] of [["prg", "Программирование", []], ["prgx", "Программирование", ["Производство"]], ["anim", "Анимация", []], ["smm", "SMM", []], ["buh2", "Бухгалтерия", []]] as [string, string, string[]][]) {
      const h = await mkh(tag, dept, extra);
      const p = await m.load.loadPipeRoles(h.s, "maksarg", D(2));
      const row = p ? p.groups.flatMap((g) => g.rows).find((r) => r.userId === h.u.id) : null;
      const sf = row ? await call({ s: h.s }, "maksarg", { action: "setFact", assignId: row.assignId, ymd: D(1), value: "5" }) : await call({ s: h.s }, "maksarg", { action: "setFact", assignId: "x", ymd: D(1), value: "5" });
      console.log(`R4|HR «${dept}»${extra.length ? " + доп. " + extra.join(",") : ""}: GET плана ${p ? "200 dept=" + p.dept : "403/null"}; setFact ${sf.status}${p ? "" : " (" + (sf.json as { error?: string }).error + ")"}`);
      assert.ok(p, `R4-3 ${dept}: GET не должен быть пустым`);
      assert.equal(p!.dept, "maksarg", `R4-3 ${dept}: отдел не подменяется (получили ${p!.dept})`);
      assert.ok(row, `R4-3 ${dept}: своя строка`);
      assert.equal(sf.status, 200, `R4-3 ${dept}: setFact своей строки`);
    }
  });
});
