import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { execSync } from "child_process";
import { hashPassword } from "./password";

const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "vd-pw-change-"));
const db = join(dir, "test.db");
process.env.DATABASE_URL = `file:${db}`;
process.env.MAIL_INTERCEPT_DIR = join(dir, "mail");
mkdirSync(process.env.MAIL_INTERCEPT_DIR, { recursive: true });

let changePassword: typeof import("./auth")["changePassword"];
let createSession: typeof import("./auth")["createSession"];
let prisma: import("@prisma/client").PrismaClient;
let userForced = "";
let userRegular = "";

describe("auth-password-change", { concurrency: false }, () => {
const TEMP = "TempPass12x";
const OLD = "OldPassw0rd1";

before(async () => {
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    cwd: root,
    env: { ...process.env, DATABASE_URL: `file:${db}` },
    stdio: "pipe",
  });
  ({ prisma } = await import("./prisma"));
  ({ changePassword, createSession } = await import("./auth"));
  const role = await prisma.role.create({
    data: { code: "employee-test-change", name: "Сотрудник", permissions: "[]" },
  });
  const forced = await prisma.user.create({
    data: {
      login: "qa.change.temp",
      passwordHash: hashPassword(TEMP),
      lastName: "Qa",
      firstName: "Temp",
      roleId: role.id,
      mustChangePassword: true,
      email: "qa.change.temp@example.test",
      status: "active",
    },
  });
  const regular = await prisma.user.create({
    data: {
      login: "qa.change.staff",
      passwordHash: hashPassword(OLD),
      lastName: "Qa",
      firstName: "Staff",
      roleId: role.id,
      mustChangePassword: false,
      email: "qa.change.staff@example.test",
      status: "active",
    },
  });
  userForced = forced.id;
  userRegular = regular.id;
});

test("принудительная смена: без текущего пароля принимается новый + повтор", async () => {
  const keep = await createSession(userForced, "127.0.0.1", "test");
  const other = await createSession(userForced, "10.0.0.2", "other");
  const result = await changePassword(userForced, "", "NewPassw0rd1", keep.token, "NewPassw0rd1");
  assert.deepEqual(result, { ok: true });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userForced } });
  assert.equal(user.mustChangePassword, false);
  const sessions = await prisma.session.findMany({ where: { userId: userForced } });
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].token, keep.token);
  assert.ok(!sessions.some((s) => s.token === other.token));
});

test("принудительная смена: текущий пароль не требуется и неверный current не мешает", async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { login: "qa.change.temp" } });
  await prisma.user.update({
    where: { id: u.id },
    data: { mustChangePassword: true, passwordHash: hashPassword("TempPass99x") },
  });
  const result = await changePassword(u.id, "totally-wrong", "AnotherPass1", undefined, "AnotherPass1");
  assert.deepEqual(result, { ok: true });
});

test("обычная смена: без текущего пароля отклоняется", async () => {
  const result = await changePassword(userRegular, "", "BrandNewPass1", undefined, "BrandNewPass1");
  assert.equal("error" in result && result.error, "Текущий пароль неверный");
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userRegular } });
  assert.equal(user.mustChangePassword, false);
});

test("обычная смена: с верным текущим проходит, чужие сессии закрываются", async () => {
  const keep = await createSession(userRegular, "127.0.0.1", "test");
  await createSession(userRegular, "10.0.0.3", "other");
  const result = await changePassword(userRegular, OLD, "BrandNewPass1", keep.token, "BrandNewPass1");
  assert.deepEqual(result, { ok: true });
  const sessions = await prisma.session.findMany({ where: { userId: userRegular } });
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].token, keep.token);
});

test("повтор пароля должен совпадать", async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { login: "qa.change.staff" } });
  await prisma.user.update({
    where: { id: u.id },
    data: { mustChangePassword: false, passwordHash: hashPassword("CurrentPass1") },
  });
  const result = await changePassword(u.id, "CurrentPass1", "Mismatch11a", undefined, "Mismatch11b");
  assert.equal("error" in result && result.error, "Пароли не совпадают");
});
});
