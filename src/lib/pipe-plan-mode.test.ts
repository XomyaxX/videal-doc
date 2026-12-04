import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./types";
import type { RolePlanPayload, RoleRow } from "./pipe-roles";

const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "vd-plan-mode-"));
const db = join(dir, "test.db");
process.env.DATABASE_URL = `file:${db}`;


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

describe("B2: переключатель «по ролям / по проектам» в плане дня Максарга", { concurrency: false }, () => {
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

  test("чистая логика: parsePlanMode / maksargPlanSwitch / planModeHref", async () => {
    const pm = await import("./pipe-plan-mode");
    assert.equal(pm.parsePlanMode(undefined), "roles", "по умолчанию — по ролям");
    assert.equal(pm.parsePlanMode("roles"), "roles");
    assert.equal(pm.parsePlanMode("projects"), "projects");
    assert.equal(pm.parsePlanMode("junk"), "roles");
    assert.deepEqual(pm.maksargPlanSwitch({ hasRoles: true, canViewProjects: true, mode: "projects" }), { showSwitch: true, effective: "projects" });
    assert.deepEqual(pm.maksargPlanSwitch({ hasRoles: true, canViewProjects: true, mode: "roles" }), { showSwitch: true, effective: "roles" });
    assert.deepEqual(pm.maksargPlanSwitch({ hasRoles: true, canViewProjects: false, mode: "projects" }), { showSwitch: false, effective: "roles" }, "нет права на проектный план — не расширяем");
    assert.deepEqual(pm.maksargPlanSwitch({ hasRoles: false, canViewProjects: true, mode: "projects" }), { showSwitch: false, effective: "roles" }, "нет плана по ролям — переключателя нет, прежний проектный план");
    assert.equal(pm.planModeHref({ dept: "maksarg", mode: "projects", date: "2026-12-03", span: "month" }), "/prod/pipeline?dept=maksarg&view=day&mode=projects&date=2026-12-03&span=month");
    assert.equal(pm.planModeHref({ dept: "maksarg", mode: "roles" }), "/prod/pipeline?dept=maksarg&view=day&mode=roles");
  });

  test("lead, emp-держатель, админ видят оба вида; outsider — как раньше, без плана по ролям; права действий не расширены", async () => {
    const pm = await import("./pipe-plan-mode");
    const { planActor } = await import("./pipe-day-server");
    const { canView } = await import("./pipe-day");
    const { dept, lead } = await setup("maksarg", { directors: 0 });
    const emp = await mkUser("emp");
    const outsider = await mkUser("out");
    const admin = await mkUser("adm", "admin");
    assert.equal((await call(lead, dept, { action: "assignRole", role: "concept_artist", userId: emp.id, startsOn: "2026-12-01" })).status, 200);
    const decide = async (u: { s: SessionUser }) => {
      const actor = await planActor(u.s);
      const roles = await m.load.loadPipeRoles(u.s, "maksarg", "2026-12-10");
      return { roles, sw: pm.maksargPlanSwitch({ hasRoles: Boolean(roles), canViewProjects: canView(actor, "maksarg"), mode: "projects" }) };
    };
    const l = await decide(lead);
    assert.ok(l.roles && l.sw.showSwitch && l.sw.effective === "projects", "lead: оба вида");
    const e = await decide(emp);
    assert.ok(e.roles && e.sw.showSwitch, "emp: оба вида (проектный план ему и так отдаёт API)");
    assert.equal(e.roles!.fullView, false, "emp в плане по ролям — по-прежнему только свои строки");
    assert.equal(e.roles!.canPlan, false, "emp без управляющих действий");
    assert.equal(l.roles!.fullView, true);
    const a = await decide(admin);
    assert.ok(a.roles && a.sw.showSwitch, "админ: оба вида");
    const o = await decide(outsider);
    assert.equal(o.roles, null, "outsider без плана по ролям");
    assert.equal(o.sw.showSwitch, false, "outsider: переключателя нет");
    assert.equal(o.sw.effective, "roles");
  });

  test("страница: view=day — алиас плана, проектный вид только при переключателе, права API те же", () => {
    const page = readFileSync(join(root, "src/app/(office)/prod/pipeline/page.tsx"), "utf8");
    assert.match(page, /rawView === "day" \? "plan" : rawView/);
    assert.match(page, /maksargPlanSwitch\(\{ hasRoles: Boolean\(roles\), canViewProjects: canView\(actor, "maksarg"\)/);
    assert.match(page, /switchShown && wantMode === "projects" \? "maksarg" : rawDept/);
    assert.match(page, /sw\.showSwitch && !only/);
    const api = readFileSync(join(root, "src/app/api/prod/pipeline/day/route.ts"), "utf8");
    assert.match(api, /canView\(actor, dept\)/, "та же проверка прав в API");
  });
});
