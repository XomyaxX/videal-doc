/**
 * Хотфикс графика отпусков на временной БД (prisma db push): норма года считает только утверждённые графики,
 * правка самого графика, мягкое удаление/восстановление, удаление частей сотрудником. Проверяется то, что вернёт сервис.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import type { SessionUser } from "../types";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { deliverVacationTransition } from "./notify-mail";
import { notify } from "../notify";
import { sendMail, siteUrl } from "../mail";

const root = join(import.meta.dirname, "../../..");
const dir = mkdtempSync(join(tmpdir(), "vd-vac-hotfix-"));
const db = join(dir, "test.db");
process.env.DATABASE_URL = `file:${db}`;

let prisma: PrismaClient;
let svc: typeof import("./service");
let roleId = "";
let seq = 0;

function sess(id: string, roleCode: string): SessionUser {
  return {
    id, login: `t${id}`, lastName: "Тест", firstName: "Т", middleName: "", fullName: "Тест", phone: "", email: "",
    roleId: "", roleCode, roleName: roleCode, permissions: [], mustChangePassword: false, totpEnabled: true, totpOk: true,
    photoFileId: "", departmentId: null, departmentName: null, extraDeptIds: [], extraDeptNames: [], positionId: null, positionName: null,
    status: "active", prodScope: "",
  } as unknown as SessionUser;
}

async function mkUser(roleCode: string, hiredAt: string | null) {
  seq += 1;
  const u = await prisma.user.create({
    data: { login: `t.vac${seq}`, passwordHash: "x", lastName: `Тестов${seq}`, firstName: "Тест", middleName: "", status: "active", mustChangePassword: false, totpEnabled: false, roleId, hiredAt: hiredAt ? new Date(`${hiredAt}T00:00:00Z`) : null },
  });
  return { id: u.id, s: sess(u.id, roleCode) };
}

async function code(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    return (e as { status?: number }).status ?? 500;
  }
}

const P = (startYmd: string, endYmd: string) => ({ startYmd, endYmd });

describe("график отпусков: хотфикс нормы года, правка и удаление", () => {
  before(async () => {
    execSync("npx prisma db push --skip-generate --accept-data-loss", { cwd: root, env: { ...process.env, DATABASE_URL: `file:${db}` }, stdio: "pipe" });
    prisma = (await import("../prisma")).prisma;
    svc = await import("./service");
    roleId = (await prisma.role.create({ data: { code: "employee", name: "Сотрудник", permissions: "[]" } })).id;
  });
  after(async () => {
    await prisma.$disconnect();
  });

  test("два черновика на один год + даты приёма: норма 28 в обоих, «Предложить» не пишет «больше нормы»; утверждённый вычитается; удалённый — нет", async () => {
    const hr = await mkUser("superadmin", "2019-01-10");
    const belov = await mkUser("employee", "2026-09-28");
    const old = await mkUser("employee", "2019-12-01"); // рабочий год 01.12.2026–30.11.2027 покрывает части A
    const mk = () => svc.createVacation(hr.s, { year: 2027, userIds: [belov.id, old.id], concurrencyLimit: 4 }, "t");
    const a = await mk();
    const b = await mk();
    await svc.saveUserPeriods(hr.s, a.id, { userId: old.id, periods: [P("2027-04-05", "2027-04-18"), P("2027-08-02", "2027-08-15")] }, "t");
    // раньше здесь было 400 «больше нормы»: дни черновика A вычитались из B
    await svc.saveUserPeriods(hr.s, b.id, { userId: old.id, periods: [P("2027-06-07", "2027-06-20"), P("2027-10-04", "2027-10-17")] }, "t");
    const vb = await svc.getVacation(hr.s, b.id);
    for (const p of vb.people) assert.equal(p.allowance, 28, p.name);
    const proposed = await svc.proposeVacation(hr.s, a.id, "t");
    assert.ok(!proposed.notes.some((n) => /больше нормы/.test(n.text)), JSON.stringify(proposed.notes));
    assert.ok(proposed.view.periods.some((p) => p.userId === belov.id), "Белову предложены дни");

    for (const status of ["collecting", "review", "approved"]) await svc.updateVacation(hr.s, a.id, { status }, "t");
    const afterApprove = await svc.getVacation(hr.s, b.id);
    assert.equal(afterApprove.people.find((p) => p.userId === old.id)?.allowance, 0, "утверждённый A вычитается из B");

    assert.equal(await code(svc.deleteVacation(hr.s, a.id, {}, "t")), 409, "утверждённый без названия не удаляется");
    assert.equal(await code(svc.deleteVacation(hr.s, a.id, { confirmTitle: "не то" }, "t")), 409);
    const del = await svc.deleteVacation(hr.s, a.id, { confirmTitle: a.title }, "t");
    assert.ok(del.periods > 0);
    assert.equal((await svc.getVacation(hr.s, b.id)).people.find((p) => p.userId === old.id)?.allowance, 28, "удалённый не участвует в норме");
    assert.equal((await svc.listVacations(hr.s)).some((r) => r.id === a.id), false);
    assert.equal(await code(svc.getVacation(hr.s, a.id)), 404);
    const journal = await prisma.vacationChange.findFirst({ where: { scheduleId: a.id, action: "delete" } });
    assert.ok(journal && JSON.parse(journal.beforeJson).periods.length === del.periods, "копия частей в журнале");
    assert.equal(await prisma.vacationPeriod.count({ where: { scheduleId: a.id } }), del.periods, "части не удалены физически");
    assert.ok((await svc.listDeletedVacations(hr.s)).some((r) => r.id === a.id));
    await svc.restoreVacation(hr.s, a.id, "t");
    assert.ok((await svc.listVacations(hr.s)).some((r) => r.id === a.id));
  });

  test("черновик удаляется сразу; рядовой не может ни удалить, ни править график", async () => {
    const hr = await mkUser("superadmin", "2019-01-10");
    const emp = await mkUser("employee", "2020-01-01");
    const v = await svc.createVacation(hr.s, { year: 2027, userIds: [emp.id] }, "t");
    assert.equal(await code(svc.deleteVacation(emp.s, v.id, {}, "t")), 403);
    assert.equal(await code(svc.updateVacation(emp.s, v.id, { concurrencyLimit: 5 }, "t")), 403);
    assert.equal(await code(svc.deleteVacation(hr.s, v.id, {}, "t")), 200);
    assert.equal(await code(svc.deleteVacation(hr.s, v.id, {}, "t")), 404);
  });

  test("правка графика: название, год, дедлайн, лимит; валидация как при создании; своё название при смене года не перезаписывается", async () => {
    const hr = await mkUser("superadmin", "2019-01-10");
    const emp = await mkUser("employee", "2020-01-01");
    const v = await svc.createVacation(hr.s, { year: 2027, userIds: [emp.id] }, "t");
    const e1 = await svc.updateVacation(hr.s, v.id, { approvalDeadline: "2026-12-20", concurrencyLimit: 4 }, "t");
    assert.equal(e1.approvalDeadline, "2026-12-20");
    assert.equal(e1.concurrencyLimit, 4);
    for (const bad of [0, 31, 2.5, "x"]) assert.equal(await code(svc.updateVacation(hr.s, v.id, { concurrencyLimit: bad as number }, "t")), 400, String(bad));
    assert.equal(await code(svc.updateVacation(hr.s, v.id, { approvalDeadline: "20.12.2026" }, "t")), 400);
    assert.equal(await code(svc.updateVacation(hr.s, v.id, { title: "   " }, "t")), 400);
    assert.equal(await code(svc.updateVacation(hr.s, v.id, { year: 1999 }, "t")), 400);
    // шаблонное название следует за годом
    assert.equal((await svc.updateVacation(hr.s, v.id, { year: 2028 }, "t")).title, "График отпусков на 2028 год");
    const named = await svc.updateVacation(hr.s, v.id, { title: "Отпуска студии" }, "t");
    assert.equal(named.title, "Отпуска студии");
    assert.equal((await svc.updateVacation(hr.s, v.id, { year: 2027 }, "t")).title, "Отпуска студии");
    // части вне нового года — смена года отклоняется
    await svc.saveUserPeriods(hr.s, v.id, { userId: emp.id, periods: [P("2027-04-05", "2027-05-02")] }, "t");
    assert.equal(await code(svc.updateVacation(hr.s, v.id, { year: 2028 }, "t")), 400);
    assert.equal((await svc.getVacation(hr.s, v.id)).year, 2027);
  });

  test("части сотрудника: удаление своей части не блокируется правилами; чужие части и после передачи на согласование — 403", async () => {
    const hr = await mkUser("superadmin", "2019-01-10");
    const emp = await mkUser("employee", "2020-01-01");
    const other = await mkUser("employee", "2020-01-01");
    const v = await svc.createVacation(hr.s, { year: 2027, userIds: [emp.id, other.id] }, "t");
    const parts = [P("2027-03-01", "2027-03-07"), P("2027-05-03", "2027-05-09"), P("2027-07-05", "2027-07-18")];
    await svc.saveUserPeriods(emp.s, v.id, { userId: emp.id, periods: parts }, "t");
    // без части в 14 дней — нарушение ст. 125; при правке это 400, при удалении части — сохраняется
    assert.equal(await code(svc.saveUserPeriods(emp.s, v.id, { userId: emp.id, periods: [parts[0], P("2027-05-03", "2027-05-10")] }, "t")), 400);
    const removed = await svc.saveUserPeriods(emp.s, v.id, { userId: emp.id, periods: parts.slice(0, 2) }, "t");
    assert.equal(removed.view.periods.filter((p) => p.userId === emp.id).length, 2);
    assert.ok(removed.violations.some((x) => x.code === "no_14"), "оставшееся нарушение возвращается как предупреждение");
    assert.equal(await code(svc.saveUserPeriods(emp.s, v.id, { userId: emp.id, periods: [] }, "t")), 200);
    assert.equal(await code(svc.saveUserPeriods(emp.s, v.id, { userId: other.id, periods: [] }, "t")), 403);
    assert.equal(await code(svc.saveUserPeriods(emp.s, v.id, { userId: emp.id, periods: [P("2027-07-05", "2027-07-18")], allowInvalid: true }, "t")), 403);
    // кадровик в черновике правит и удаляет части сотрудника
    assert.equal(await code(svc.saveUserPeriods(hr.s, v.id, { userId: other.id, periods: [P("2027-09-06", "2027-09-19"), P("2027-11-01", "2027-11-14")] }, "t")), 200);
    assert.equal(await code(svc.saveUserPeriods(hr.s, v.id, { userId: other.id, periods: [P("2027-09-06", "2027-09-19")] }, "t")), 200);
    for (const status of ["collecting", "review"]) await svc.updateVacation(hr.s, v.id, { status }, "t");
    assert.equal(await code(svc.saveUserPeriods(emp.s, v.id, { userId: emp.id, periods: [] }, "t")), 403);
    assert.equal(await code(svc.saveUserPeriods(hr.s, v.id, { userId: other.id, periods: [] }, "t")), 200);
  });

  test("два параллельных перехода draft→collecting на настоящей SQLite: один updateMany, одна рассылка, второй 409", async () => {
    const hr = await mkUser("superadmin", "2019-01-10");
    const emp = await prisma.user.create({
      data: {
        login: `t.vac-mail-${++seq}`,
        passwordHash: "x",
        lastName: "Почтовый",
        firstName: "Тест",
        middleName: "",
        status: "active",
        email: "qa.race@local.test",
        mustChangePassword: false,
        totpEnabled: false,
        roleId,
        hiredAt: new Date("2020-01-01T00:00:00Z"),
      },
    });
    const v = await svc.createVacation(hr.s, { year: 2027, userIds: [emp.id] }, "t");
    const mailDir = join(dir, `race-mail-${v.id}`);
    mkdirSync(mailDir, { recursive: true });
    const prevIntercept = process.env.MAIL_INTERCEPT_DIR;
    const prevEnabled = process.env.VACATION_MAIL_ENABLED;
    process.env.MAIL_INTERCEPT_DIR = mailDir;
    process.env.VACATION_MAIL_ENABLED = "1";
    const beforeN = await prisma.notification.count({ where: { userId: emp.id } });
    const settled = await Promise.allSettled([
      svc.updateVacation(hr.s, v.id, { status: "collecting" }, "t"),
      svc.updateVacation(hr.s, v.id, { status: "collecting" }, "t"),
    ]);
    const ok = settled.filter((r) => r.status === "fulfilled");
    const conflict = settled.filter((r) => r.status === "rejected" && (r.reason as { status?: number })?.status === 409);
    assert.equal(ok.length, 1, JSON.stringify(settled.map((r) => r.status === "rejected" ? (r.reason as Error).message : "ok")));
    assert.equal(conflict.length, 1);
    const row = await prisma.vacationSchedule.findUniqueOrThrow({ where: { id: v.id } });
    assert.equal(row.status, "collecting");
    assert.ok(row.collectingNotifiedAt);
    for (let i = 0; i < 20; i++) {
      const n = await prisma.notification.count({ where: { userId: emp.id } });
      const files = readdirSync(mailDir).filter((f) => f.endsWith(".json"));
      if (n >= beforeN + 1 && files.length >= 1) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(await prisma.notification.count({ where: { userId: emp.id } }), beforeN + 1);
    assert.equal(readdirSync(mailDir).filter((f) => f.endsWith(".json")).length, 1);
    if (prevIntercept === undefined) delete process.env.MAIL_INTERCEPT_DIR;
    else process.env.MAIL_INTERCEPT_DIR = prevIntercept;
    if (prevEnabled === undefined) delete process.env.VACATION_MAIL_ENABLED;
    else process.env.VACATION_MAIL_ENABLED = prevEnabled;
    rmSync(mailDir, { recursive: true, force: true });
  });

  test("реальный notify: флаг off — 0 писем даже руководителю/АХО; флаг on — по одному письму на адресата, без дубля mailInboxCopy", async () => {
    const ahoRole = await prisma.role.create({
      data: { code: `aho-qa-${seq}`, name: "АХО", permissions: "[]" },
    });
    const aho = await prisma.user.create({
      data: {
        login: `t.vac-aho-${++seq}`,
        passwordHash: "x",
        lastName: "Ахов",
        firstName: "Тест",
        middleName: "",
        status: "active",
        email: "qa.aho@local.test",
        mustChangePassword: false,
        totpEnabled: false,
        roleId: ahoRole.id,
        hiredAt: new Date("2020-01-01T00:00:00Z"),
      },
    });
    const emp = await prisma.user.create({
      data: {
        login: `t.vac-emp-${++seq}`,
        passwordHash: "x",
        lastName: "Сотрудников",
        firstName: "Тест",
        middleName: "",
        status: "active",
        email: "qa.emp@local.test",
        mustChangePassword: false,
        totpEnabled: false,
        roleId,
        hiredAt: new Date("2020-01-01T00:00:00Z"),
      },
    });
    const empDup = await prisma.user.create({
      data: {
        login: `t.vac-dup-${++seq}`,
        passwordHash: "x",
        lastName: "Дублев",
        firstName: "Тест",
        middleName: "",
        status: "active",
        email: "qa.emp@local.test",
        mustChangePassword: false,
        totpEnabled: false,
        roleId,
        hiredAt: new Date("2020-01-01T00:00:00Z"),
      },
    });
    const members = [aho, emp, empDup].map((u) => ({
      userId: u.id,
      email: u.email,
      name: `${u.lastName} ${u.firstName}`,
      status: "active",
      deletedAt: null,
      periods: [],
    }));
    const run = async (label: string, env: Record<string, string | undefined>) => {
      const mailDir = join(dir, `real-notify-${label}`);
      mkdirSync(mailDir, { recursive: true });
      const prev = process.env.MAIL_INTERCEPT_DIR;
      process.env.MAIL_INTERCEPT_DIR = mailDir;
      const result = await deliverVacationTransition(
        { kind: "collecting", year: 2027, scheduleId: `s-${label}`, members },
        { env, notify, sendMail, siteUrl, log: () => {} },
      );
      await new Promise((r) => setTimeout(r, 50));
      const files = readdirSync(mailDir).filter((f) => f.endsWith(".json"));
      if (prev === undefined) delete process.env.MAIL_INTERCEPT_DIR;
      else process.env.MAIL_INTERCEPT_DIR = prev;
      return { result, files, mailDir };
    };
    const off = await run("off", {});
    assert.equal(off.result.mailed, 0);
    assert.equal(off.result.inbox, 3);
    assert.equal(off.files.length, 0, `flag off must not write mail-out: ${off.files}`);
    rmSync(off.mailDir, { recursive: true, force: true });

    const on = await run("on", { VACATION_MAIL_ENABLED: "1" });
    assert.equal(on.result.inbox, 3);
    assert.equal(on.result.mailed, 2, "один адресат на уникальный email, без копии mailInboxCopy");
    assert.equal(on.files.length, 2, `expected 2 intercepted letters, got ${on.files.length}`);
    rmSync(on.mailDir, { recursive: true, force: true });
  });
});
