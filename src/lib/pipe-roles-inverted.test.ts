import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "./types";
import type { RolePlanPayload, RoleRow } from "./pipe-roles";

const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "vd-roles-inverted-"));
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
async function view(u: { s: SessionUser }, dept: string, ymd: string): Promise<RolePlanPayload> {
  const p = await m.load.loadPipeRoles(u.s, dept, ymd);
  assert.ok(p, "план загружен");
  return p;
}
const rowsOf = (p: RolePlanPayload, role: string) => p.groups.find((g) => g.role === role)!.rows;
const HAVE_SQLITE3 = (() => { try { execSync("sqlite3 -version", { stdio: "pipe" }); return true; } catch { return false; } })();
const SCRIPT = join(root, "scripts/maksarg-roles-fix-inverted.sh");
function runScript(args: string[], env: Record<string, string> = {}) {
  try {
    const out = execSync(`bash ${SCRIPT} ${args.join(" ")}`, { env: { ...process.env, DB: db, ...env }, stdio: "pipe" }).toString();
    return { rc: 0, out };
  } catch (e) {
    const x = e as { status?: number; stdout?: Buffer; stderr?: Buffer };
    return { rc: x.status ?? 1, out: `${x.stdout ?? ""}${x.stderr ?? ""}` };
  }
}

describe("назначение с концом раньше начала (P4-2)", { concurrency: false }, () => {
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

  test("чистая логика: isAnnulledPeriod и effectiveEndsOn", async () => {
    const r = await import("./pipe-roles");
    assert.equal(r.isAnnulledPeriod("2026-12-16", "2026-12-02"), true);
    assert.equal(r.isAnnulledPeriod("2027-01-01", "2026-12-01"), true);
    assert.equal(r.isAnnulledPeriod("2026-12-16", "2026-12-16"), false, "один день — не аннулировано");
    assert.equal(r.isAnnulledPeriod("2026-12-16", null), false);
    assert.equal(r.effectiveEndsOn(null, "2026-12-02"), "2026-12-01");
    assert.equal(r.effectiveEndsOn(null, "2026-12-16"), "2026-12-15");
  });

  test("увольнение ДО начала роли режиссёра: строки нет в списке, периода «с 16.12 по 02.12» нет", async () => {
    const { dept, lead, dirs } = await setup("maksarg", { directors: 1 });
    const future = await mkUser("futdir");
    const r = await call(lead, dept, { action: "assignRole", role: "director", userId: future.id, startsOn: "2026-12-16" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const before = rowsOf(await view(lead, dept, "2026-12-10"), "director");
    assert.ok(before.some((x) => x.userId === future.id), "до увольнения будущий режиссёр в списке");
    await m.prisma.user.update({ where: { id: future.id }, data: { status: "dismissed", deletedAt: new Date("2026-12-02T12:00:00+06:00") } });
    for (const ymd of ["2026-12-10", "2026-12-20"]) {
      const p = await view(lead, dept, ymd);
      const dirsRows = rowsOf(p, "director");
      assert.ok(!dirsRows.some((x) => x.userId === future.id), `${ymd}: уволенный до старта не в списке режиссёров`);
      assert.ok(dirsRows.some((x) => x.userId === dirs[0].id), `${ymd}: остальные режиссёры на месте`);
      for (const g of p.groups) for (const row of g.rows) assert.ok(!(row.endsOn && row.endsOn < row.startsOn), `${ymd}: перевёрнутого периода нет (${row.name})`);
    }
  });

  test("увольнение ПОСРЕДИ роли: конец = день до увольнения, строка остаётся (как раньше)", async () => {
    const { dept, lead } = await setup("maksarg", { directors: 0 });
    const d = await mkUser("middir");
    assert.equal((await call(lead, dept, { action: "assignRole", role: "director", userId: d.id, startsOn: "2026-12-01" })).status, 200);
    await m.prisma.user.update({ where: { id: d.id }, data: { status: "dismissed", deletedAt: new Date("2026-12-16T10:00:00+06:00") } });
    const row = rowsOf(await view(lead, dept, "2026-12-10"), "director").find((x) => x.userId === d.id);
    assert.ok(row, "строка есть");
    assert.equal(row!.startsOn, "2026-12-01");
    assert.equal(row!.endsOn, "2026-12-15");
    const onStart = await mkUser("startday");
    assert.equal((await call(lead, dept, { action: "assignRole", role: "director", userId: onStart.id, startsOn: "2026-12-16" })).status, 200);
    await m.prisma.user.update({ where: { id: onStart.id }, data: { status: "dismissed", deletedAt: new Date("2026-12-16T09:00:00+06:00") } });
    assert.ok(!rowsOf(await view(lead, dept, "2026-12-10"), "director").some((x) => x.userId === onStart.id), "уволен в день начала — назначение не состоялось");
  });

  test("список режиссёров и ПР: промт-режиссёр, уволенный до старта, тоже не показывается и не даёт план", async () => {
    const { dept, lead } = await setup("maksarg", { directors: 0 });
    const a = await mkUser("pr");
    assert.ok((await m.set.saveRoleSettings({ dept, actorId: "system:test", today: "2026-12-01", input: { nameMap: { alexander: { userId: a.id, startsOn: "2026-12-16" } } } })).ok);
    await m.prisma.user.update({ where: { id: a.id }, data: { status: "dismissed", deletedAt: new Date("2026-12-02T12:00:00+06:00") } });
    const p = await view(lead, dept, "2026-12-10");
    assert.ok(!rowsOf(p, "prompt_director").some((x) => x.userId === a.id));
  });

  test("снятие человека из слота ДО его старта не пишет конец раньше начала", async () => {
    const { dept, lead } = await setup("maksarg", { directors: 0 });
    const a = await mkUser("slot");
    assert.ok((await m.set.saveRoleSettings({ dept, actorId: "system:test", today: "2026-12-01", input: { nameMap: { alexander: { userId: a.id, startsOn: "2027-01-01" } } } })).ok);
    const rm = await m.set.saveRoleSettings({ dept, actorId: "system:test", today: "2026-12-01", input: { nameMap: { alexander: { userId: null } } } });
    assert.ok(rm.ok, JSON.stringify(rm));
    const rows = await m.prisma.pipeRoleAssign.findMany({ where: { dept, stubKey: "alexander" } });
    assert.ok(rows.length >= 1);
    for (const r of rows) assert.ok(!(r.endsOn && r.endsOn < r.startsOn), `в БД нет end<start (${r.startsOn}–${r.endsOn})`);
    assert.ok(!rows.some((r) => r.userId === a.id), "снятый человек в слоте не остался");
    // обычное снятие посреди роли: как раньше — закрытие сегодняшним днём
    const b = await mkUser("slot2");
    assert.ok((await m.set.saveRoleSettings({ dept, actorId: "system:test", today: "2026-12-01", input: { nameMap: { kirill: { userId: b.id, startsOn: "2026-11-01" } } } })).ok);
    assert.ok((await m.set.saveRoleSettings({ dept, actorId: "system:test", today: "2026-12-10", input: { nameMap: { kirill: { userId: null } } } })).ok);
    const kr = (await m.prisma.pipeRoleAssign.findMany({ where: { dept, stubKey: "kirill", userId: b.id } }))[0];
    assert.equal(kr.endsOn, "2026-12-10");
    void lead;
  });

  test("доступ к плану: держатель только перевёрнутой строки — не держатель", async () => {
    const { dept } = await setup("maksarg", { directors: 0 });
    const u = await mkUser("ghost");
    await m.prisma.pipeRoleAssign.create({ data: { dept, role: "director", userId: u.id, startsOn: "2027-01-01", endsOn: "2026-12-01", createdById: u.id } });
    const { planActor } = await import("./pipe-day-server");
    assert.equal(await m.load.canAccessRolePlan(u.s, await planActor(u.s), dept, "2026-12-10"), false);
  });

  test("скрипт данных: dry-run, --apply только с подтверждениями, строки с фактом не трогает, повтор ничего не меняет, откат", { skip: !HAVE_SQLITE3 && "нет sqlite3 CLI" }, async () => {
    const { dept } = await setup("maksarg", { directors: 0 });
    const lead = await mkUser("fixlead");
    const mk = (startsOn: string, endsOn: string | null, stubName: string) => m.prisma.pipeRoleAssign.create({ data: { dept, role: "prompt_director", userId: null, startsOn, endsOn, stubName, createdById: lead.id } });
    const bad1 = await mk("2027-01-01", "2026-12-01", "Аним");
    const bad2 = await mk("2026-12-16", "2026-12-02", "С фактом");
    const okRow = await mk("2026-12-01", "2026-12-15", "Нормальный");
    await m.prisma.pipeRoleFact.create({ data: { dept, assignId: bad2.id, role: "prompt_director", ymd: "2026-12-03", quantity: 30, unit: "seconds", submittedById: lead.id } });
    const dir = await m.prisma.pipeRoleAssign.create({ data: { dept, role: "director", userId: null, startsOn: "2026-12-01", stubName: "Реж", createdById: lead.id } });
    await m.prisma.pipeRoleLink.create({ data: { dept, directorAssignId: dir.id, promptAssignId: bad1.id, startsOn: "2026-12-01", createdById: lead.id } });
    const snap = () => execSync(`sqlite3 ${db} "select id,startsOn,endsOn,userId from PipeRoleAssign order by id; select count(*) from PipeRoleLink; select count(*) from PipeRoleFact;"`).toString();
    const s0 = snap();
    const dry = runScript([]);
    assert.equal(dry.rc, 0, dry.out);
    assert.match(dry.out, /Перевёрнутых назначений \(endsOn < startsOn\): 2/);
    assert.ok(dry.out.includes(bad1.id) && dry.out.includes(bad2.id) && !dry.out.includes(okRow.id));
    assert.match(dry.out, /НЕ ТРОГАТЬ: есть факт/);
    assert.match(dry.out, /DRY-RUN/);
    assert.equal(snap(), s0, "dry-run ничего не меняет");
    for (const env of [{}, { I_HAVE_OWNER_YES: "да" }, { I_HAVE_OWNER_YES: "да", RELEASE_BACKUP_OK: "да" }] as Record<string, string>[]) {
      const r = runScript(["--apply"], env);
      assert.equal(r.rc, 2, `без полного набора подтверждений отказ: ${r.out}`);
    }
    assert.equal(snap(), s0);
    const bk = mkdtempSync(join(tmpdir(), "vd-bk-"));
    const envOk = { I_HAVE_OWNER_YES: "да", RELEASE_BACKUP_OK: "да", BACKUP_DIR: bk };
    const ap = runScript(["--apply"], envOk);
    assert.equal(ap.rc, 0, ap.out);
    assert.match(ap.out, /аннулировано 1/);
    const ids = (await m.prisma.pipeRoleAssign.findMany({ where: { dept } })).map((r) => r.id);
    assert.ok(!ids.includes(bad1.id), "строка без факта аннулирована");
    assert.ok(ids.includes(bad2.id), "строка с фактом осталась");
    assert.ok(ids.includes(okRow.id) && ids.includes(dir.id), "нормальные строки целы");
    assert.equal(await m.prisma.pipeRoleLink.count({ where: { dept } }), 0, "связь аннулированной ушла каскадом (сохранена в откате)");
    const s1 = snap();
    const again = runScript(["--apply"], envOk);
    assert.equal(again.rc, 0, again.out);
    assert.match(again.out, /Все перевёрнутые строки с фактом/);
    assert.equal(snap(), s1, "повторный --apply ничего не меняет");
    const rb = readdirSync(bk).filter((f) => f.startsWith("inverted-assigns-rollback-"));
    assert.equal(rb.length, 1, "второй запуск не создал нового отката");
    const back = runScript(["--rollback", join(bk, rb[0])], { I_HAVE_OWNER_YES: "да" });
    assert.equal(back.rc, 0, back.out);
    assert.equal(snap(), s0, "откат вернул БД точно к исходному");
    const back2 = runScript(["--rollback", join(bk, rb[0])], { I_HAVE_OWNER_YES: "да" });
    assert.equal(back2.rc, 0, back2.out);
    assert.equal(snap(), s0, "повторный откат безопасен");
  });

  // SEO 03.12 14:20: сверка числа INSERT до удаления, сверка после --rollback, createdAt числом
  async function scenario() {
    const { dept } = await setup("maksarg", { directors: 0 });
    const lead = await mkUser("chklead");
    const mk = (role: "director" | "prompt_director", startsOn: string, endsOn: string | null, stubName: string) =>
      m.prisma.pipeRoleAssign.create({ data: { dept, role, userId: null, startsOn, endsOn, stubName, createdById: lead.id } });
    const badP = await mk("prompt_director", "2027-01-01", "2026-12-01", "Аним\nс переносом 'кавычка'");
    const badD = await mk("director", "2026-12-20", "2026-12-05", "Реж-перевёрнутый");
    const dir = await mk("director", "2026-12-01", null, "Реж");
    const pr = await mk("prompt_director", "2026-12-01", null, "ПР");
    await m.prisma.pipeRoleLink.create({ data: { dept, directorAssignId: dir.id, promptAssignId: badP.id, startsOn: "2026-12-01", createdById: lead.id } });
    await m.prisma.pipeRoleLink.create({ data: { dept, directorAssignId: badD.id, promptAssignId: pr.id, startsOn: "2026-12-01", createdById: lead.id } });
    await m.prisma.pipeRoleLink.create({ data: { dept, directorAssignId: dir.id, promptAssignId: pr.id, startsOn: "2026-12-01", createdById: lead.id } });
    return { dept, badP, badD, dir, pr };
  }
  // побайтный снимок обеих таблиц (порядок по id: после отката rowid другой, содержимое — то же)
  const dump = () => execSync(`sqlite3 -bail -cmd ".timeout 10000" ${db} ".mode insert PipeRoleAssign" "SELECT * FROM PipeRoleAssign ORDER BY id;" ".mode insert PipeRoleLink" "SELECT * FROM PipeRoleLink ORDER BY id;"`).toString();
  const sq = (sql: string) => execSync(`sqlite3 -bail -cmd ".timeout 10000" ${db} "${sql}"`).toString().trim();
  const envOk = (bk: string) => ({ I_HAVE_OWNER_YES: "да", RELEASE_BACKUP_OK: "да", BACKUP_DIR: bk });
  const rbFile = (bk: string) => { const f = readdirSync(bk).filter((x) => x.startsWith("inverted-assigns-rollback-")); assert.equal(f.length, 1); return join(bk, f[0]); };

  test("сверка: apply → rollback побайтно возвращает Assign/Link, createdAt остаётся числом (мс), откат с отпечатком", { skip: !HAVE_SQLITE3 && "нет sqlite3 CLI" }, async () => {
    const { badP, badD } = await scenario();
    assert.equal(sq("SELECT DISTINCT typeof(createdAt) FROM PipeRoleAssign UNION SELECT DISTINCT typeof(createdAt) FROM PipeRoleLink;"), "integer");
    const d0 = dump();
    const bk = mkdtempSync(join(tmpdir(), "vd-bk-chk-"));
    const ap = runScript(["--apply"], envOk(bk));
    assert.equal(ap.rc, 0, ap.out);
    assert.match(ap.out, /INSERT: назначений 2 из 2, связей 2 из 2, всего 4/);
    assert.match(ap.out, /аннулировано 2 \(связей каскадом 2\)/);
    assert.equal(sq(`SELECT count(*) FROM PipeRoleAssign WHERE id IN ('${badP.id}','${badD.id}');`), "0");
    assert.equal(sq("SELECT count(*) FROM PipeRoleLink;"), "1");
    const rb = rbFile(bk);
    const txt = readFileSync(rb, "utf8");
    assert.match(txt, /^-- expect: assign=2 link=2$/m);
    assert.match(txt, /^-- insert-sha256: [0-9a-f]{64}$/m);
    assert.equal(execSync(`stat -c %a ${rb}`).toString().trim(), "600");
    const back = runScript(["--rollback", rb], { I_HAVE_OWNER_YES: "да" });
    assert.equal(back.rc, 0, back.out);
    assert.match(back.out, /назначений 2 из 2 \(совпадают с откатом\), связей 2 из 2 \(совпадают\)/);
    assert.equal(dump(), d0, "Assign/Link побайтно как до apply");
    assert.equal(sq("SELECT DISTINCT typeof(createdAt) FROM PipeRoleAssign UNION SELECT DISTINCT typeof(createdAt) FROM PipeRoleLink;"), "integer", "createdAt после отката — число, не текст");
    const back2 = runScript(["--rollback", rb], { I_HAVE_OWNER_YES: "да" });
    assert.equal(back2.rc, 0, back2.out);
    assert.equal(dump(), d0, "повторный откат безопасен");
  });

  test("сверка: rollback-файл с неверным числом INSERT → STOP до удаления, БД не тронута", { skip: !HAVE_SQLITE3 && "нет sqlite3 CLI" }, async () => {
    await scenario();
    const d0 = dump();
    // подмена sqlite3 в PATH: выгрузка PipeRoleLink для отката теряет первую строку (имитация недописанного файла)
    const fake = mkdtempSync(join(tmpdir(), "vd-fake-sqlite-"));
    const real = execSync("command -v sqlite3", { shell: "/bin/bash" }).toString().trim();
    writeFileSync(join(fake, "sqlite3"), `#!/usr/bin/env bash\nfor a in "$@"; do [[ $a == ".mode insert PipeRoleLink" ]] && { "${real}" "$@" | tail -n +2; exit \${PIPESTATUS[0]}; }; done\nexec "${real}" "$@"\n`);
    chmodSync(join(fake, "sqlite3"), 0o755);
    const bk = mkdtempSync(join(tmpdir(), "vd-bk-bad-"));
    const ap = runScript(["--apply"], { ...envOk(bk), PATH: `${fake}:${process.env.PATH}` });
    assert.equal(ap.rc, 3, ap.out);
    assert.match(ap.out, /STOP: число INSERT в откате не совпадает.*связей 1≠2/);
    assert.match(ap.out, /БД НЕ менялась/);
    assert.equal(dump(), d0, "БД не тронута");
  });

  test("сверка: испорченный откат → rc≠0 (подмена значения — STOP до чтения; конфликт INSERT OR IGNORE — rc=4 и честные числа)", { skip: !HAVE_SQLITE3 && "нет sqlite3 CLI" }, async () => {
    const { badP } = await scenario();
    const d0 = dump();
    const bk = mkdtempSync(join(tmpdir(), "vd-bk-rb-"));
    const ap = runScript(["--apply"], envOk(bk));
    assert.equal(ap.rc, 0, ap.out);
    const rb = rbFile(bk);
    const d1 = dump();
    // 1) значение в INSERT подменено → отпечаток не совпал, БД не меняется
    const bad = join(bk, "tampered.sql");
    writeFileSync(bad, readFileSync(rb, "utf8").replace("'2027-01-01'", "'2027-02-01'"));
    const t1 = runScript(["--rollback", bad], { I_HAVE_OWNER_YES: "да" });
    assert.equal(t1.rc, 3, t1.out);
    assert.match(t1.out, /STOP: откат не совпадает с отпечатком/);
    assert.equal(dump(), d1, "БД не тронута");
    // 2) INSERT удалён вместе с правкой expect → счёт не совпал с sha
    const cut = join(bk, "cut.sql");
    writeFileSync(cut, readFileSync(rb, "utf8").split("\n").filter((l) => !l.startsWith("INSERT OR IGNORE INTO PipeRoleLink")).join("\n").replace("link=2", "link=0"));
    const t2 = runScript(["--rollback", cut], { I_HAVE_OWNER_YES: "да" });
    assert.equal(t2.rc, 3, t2.out);
    assert.equal(dump(), d1);
    // 3) файл цел, но в БД уже есть строка с тем же id и другим содержимым → INSERT OR IGNORE пропустит, сверка после → rc=4
    sq(`INSERT INTO PipeRoleAssign (id,dept,role,userId,stubKey,stubName,startsOn,endsOn,createdById,createdAt) SELECT '${badP.id}',dept,role,NULL,stubKey,'ЧУЖАЯ',startsOn,NULL,createdById,createdAt FROM PipeRoleAssign LIMIT 1;`);
    const t3 = runScript(["--rollback", rb], { I_HAVE_OWNER_YES: "да" });
    assert.equal(t3.rc, 4, t3.out);
    assert.match(t3.out, /назначений 2 из 2 \(РАСХОДЯТСЯ с откатом\)/);
    assert.match(t3.out, /ОШИБКА: после отката БД не совпадает/);
    assert.notEqual(dump(), d0);
  });

  test("скрипт: sqlite3 только в безопасной форме (нет `sqlite3 \"$DB\" \"…\" < file`)", () => {
    const code = readFileSync(SCRIPT, "utf8").split("\n").filter((l) => !l.trimStart().startsWith("#"));
    for (const line of code.filter((l) => /\bsqlite3 /.test(l))) {
      assert.ok(!/sqlite3[^|]*<\s*["$\w]/.test(line), `нет перенаправления stdin в sqlite3: ${line}`);
      assert.match(line, /sqlite3 -bail -cmd "\.timeout 10000" "\$DB"/, line);
    }
  });
});
