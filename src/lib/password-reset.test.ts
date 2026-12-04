import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { execSync } from "child_process";
import { hashPassword } from "./password";

const root = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "vd-pw-reset-"));
const db = join(dir, "test.db");
const mailDir = join(dir, "mail");
process.env.DATABASE_URL = `file:${db}`;
process.env.MAIL_INTERCEPT_DIR = mailDir;
process.env.SITE_URL = "http://127.0.0.1:3121";
mkdirSync(mailDir, { recursive: true });

let requestPasswordReset: typeof import("./password-reset")["requestPasswordReset"];
let completePasswordReset: typeof import("./password-reset")["completePasswordReset"];
let hashResetToken: typeof import("./password-reset")["hashResetToken"];
let RESET_NEUTRAL_MESSAGE: string;
let prisma: import("@prisma/client").PrismaClient;

describe("password-reset", { concurrency: false }, () => {

function mailFiles() {
  return readdirSync(mailDir).filter((f) => f.endsWith(".json"));
}

function readMails() {
  return mailFiles().map((f) => JSON.parse(readFileSync(join(mailDir, f), "utf8")) as {
    to?: string;
    subject?: string;
    text?: string;
  });
}

function tokenFromMail(to: string) {
  const mail = readMails().reverse().find((m) => m.to === to && String(m.subject).includes("Сброс"));
  assert.ok(mail, `no reset mail to ${to}`);
  const match = String(mail.text).match(/token=([0-9a-f]+)/i);
  assert.ok(match, "token not found in mail");
  return match[1];
}

before(async () => {
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    cwd: root,
    env: { ...process.env, DATABASE_URL: `file:${db}` },
    stdio: "pipe",
  });
  ({ prisma } = await import("./prisma"));
  const reset = await import("./password-reset");
  requestPasswordReset = reset.requestPasswordReset;
  completePasswordReset = reset.completePasswordReset;
  hashResetToken = reset.hashResetToken;
  RESET_NEUTRAL_MESSAGE = reset.RESET_NEUTRAL_MESSAGE;
  const role = await prisma.role.create({
    data: { code: "employee-test-reset", name: "Сотрудник", permissions: "[]" },
  });
  const base = {
    roleId: role.id,
    passwordHash: hashPassword("StartPassw1"),
    lastName: "Qa",
    firstName: "Reset",
    mustChangePassword: false,
  };
  await prisma.user.createMany({
    data: [
      { ...base, login: "qa.reset.ok", email: "qa.reset.ok@example.test", status: "active" },
      { ...base, login: "qa.reset.gone", email: "qa.reset.gone@example.test", status: "dismissed", deletedAt: new Date() },
      { ...base, login: "qa.reset.none", email: "", status: "active", firstName: "NoMail" },
    ],
  });
});

test("успешный сброс по email: нейтральный ответ, письмо, вход с новым паролем, токен одноразовый", async () => {
  const beforeCount = mailFiles().length;
  const res = await requestPasswordReset({ ident: "qa.reset.ok@example.test", ip: "10.9.8.1" });
  assert.equal(res.message, RESET_NEUTRAL_MESSAGE);
  assert.equal(mailFiles().length, beforeCount + 1);
  const token = tokenFromMail("qa.reset.ok@example.test");
  const first = await completePasswordReset({
    token,
    next: "FreshPassw1",
    confirm: "FreshPassw1",
    ip: "10.9.8.1",
  });
  assert.deepEqual(first, { ok: true });
  const user = await prisma.user.findUniqueOrThrow({ where: { login: "qa.reset.ok" } });
  assert.equal(user.mustChangePassword, false);
  assert.equal(await prisma.session.count({ where: { userId: user.id } }), 0);
  const notice = readMails().filter((m) => m.to === "qa.reset.ok@example.test" && String(m.subject).includes("изменён"));
  assert.ok(notice.length >= 1);
  const second = await completePasswordReset({
    token,
    next: "OtherPassw1",
    confirm: "OtherPassw1",
    ip: "10.9.8.1",
  });
  assert.equal("error" in second && second.error, "Ссылка недействительна или уже использована");
});

test("новый запрос гасит старый токен", async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { login: "qa.reset.ok" } });
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: hashPassword("StartPassw1") },
  });
  await requestPasswordReset({ ident: "qa.reset.ok", ip: "10.9.8.2" });
  const firstToken = tokenFromMail("qa.reset.ok@example.test");
  await requestPasswordReset({ ident: "qa.reset.ok", ip: "10.9.8.2" });
  const secondToken = tokenFromMail("qa.reset.ok@example.test");
  assert.notEqual(firstToken, secondToken);
  const stale = await completePasswordReset({
    token: firstToken,
    next: "FreshPassw2",
    confirm: "FreshPassw2",
    ip: "10.9.8.2",
  });
  assert.equal("error" in stale && stale.error, "Ссылка недействительна или уже использована");
  const fresh = await completePasswordReset({
    token: secondToken,
    next: "FreshPassw2",
    confirm: "FreshPassw2",
    ip: "10.9.8.2",
  });
  assert.deepEqual(fresh, { ok: true });
});

test("истёкший токен отклоняется", async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { login: "qa.reset.ok" } });
  const raw = "a".repeat(64);
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashResetToken(raw),
      expiresAt: new Date(Date.now() - 60_000),
      requestIp: "10.9.8.3",
    },
  });
  const result = await completePasswordReset({
    token: raw,
    next: "FreshPassw3",
    confirm: "FreshPassw3",
    ip: "10.9.8.3",
  });
  assert.equal("error" in result && result.error, "Ссылка недействительна или уже использована");
});

test("неизвестный email: тот же ответ, письма нет", async () => {
  const before = mailFiles().length;
  const res = await requestPasswordReset({ ident: "nobody@example.test", ip: "10.9.8.4" });
  assert.equal(res.message, RESET_NEUTRAL_MESSAGE);
  assert.equal(mailFiles().length, before);
});

test("уволенному письмо не отправляется, ответ тот же", async () => {
  const before = mailFiles().length;
  const res = await requestPasswordReset({ ident: "qa.reset.gone@example.test", ip: "10.9.8.5" });
  assert.equal(res.message, RESET_NEUTRAL_MESSAGE);
  assert.equal(mailFiles().length, before);
  const reqs = await prisma.passwordResetRequest.findMany({
    where: { ip: "10.9.8.5" },
    orderBy: { createdAt: "desc" },
    take: 1,
  });
  assert.equal(reqs[0]?.result, "ineligible");
});

test("лимит 3 запроса в час на IP: четвёртый без письма, ответ тот же", async () => {
  const ip = "10.9.8.9";
  const before = mailFiles().length;
  for (let i = 0; i < 3; i++) {
    const res = await requestPasswordReset({ ident: "nobody-limit@example.test", ip });
    assert.equal(res.message, RESET_NEUTRAL_MESSAGE);
  }
  assert.equal(mailFiles().length, before);
  const fourth = await requestPasswordReset({ ident: "qa.reset.ok@example.test", ip });
  assert.equal(fourth.message, RESET_NEUTRAL_MESSAGE);
  assert.equal(mailFiles().length, before, "rate-limited request must not send mail");
  const last = await prisma.passwordResetRequest.findFirst({
    where: { ip },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(last?.result, "rate_limited");
});

test("один email у двух активных учёток: нейтральный ответ, письма нет", async () => {
  const role = await prisma.role.findFirstOrThrow({ where: { code: "employee-test-reset" } });
  const shared = "qa.shared@example.test";
  const base = {
    roleId: role.id,
    passwordHash: hashPassword("StartPassw1"),
    lastName: "Qa",
    firstName: "Share",
    mustChangePassword: false,
    email: shared,
    status: "active",
  };
  await prisma.user.createMany({
    data: [
      { ...base, login: "qa.share.a" },
      { ...base, login: "qa.share.b", firstName: "ShareB" },
    ],
  });
  const before = mailFiles().length;
  const byEmail = await requestPasswordReset({ ident: shared, ip: "10.9.8.20" });
  assert.equal(byEmail.message, RESET_NEUTRAL_MESSAGE);
  assert.equal(mailFiles().length, before);
  const rec = await prisma.passwordResetRequest.findFirst({
    where: { ip: "10.9.8.20" },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(rec?.result, "ambiguous");
});

test("тот же общий email: сброс по логину активной учётки отправляет одно письмо", async () => {
  const before = mailFiles().length;
  const res = await requestPasswordReset({ ident: "qa.share.a", ip: "10.9.8.21" });
  assert.equal(res.message, RESET_NEUTRAL_MESSAGE);
  assert.equal(mailFiles().length, before + 1);
  const token = tokenFromMail("qa.shared@example.test");
  const row = await prisma.passwordResetToken.findFirst({
    where: { usedAt: null },
    include: { user: { select: { login: true } } },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(row?.user.login, "qa.share.a");
  assert.ok(token);
});

test("общий email: одна активная и одна уволенная — письмо только активной", async () => {
  const role = await prisma.role.findFirstOrThrow({ where: { code: "employee-test-reset" } });
  const shared = "qa.mixedmail@example.test";
  const base = {
    roleId: role.id,
    passwordHash: hashPassword("StartPassw1"),
    lastName: "Qa",
    mustChangePassword: false,
    email: shared,
  };
  await prisma.user.createMany({
    data: [
      { ...base, login: "qa.mixed.active", firstName: "Active", status: "active" },
      {
        ...base,
        login: "qa.mixed.gone",
        firstName: "Gone",
        status: "dismissed",
        deletedAt: new Date(),
      },
    ],
  });
  const before = mailFiles().length;
  const res = await requestPasswordReset({ ident: shared, ip: "10.9.8.22" });
  assert.equal(res.message, RESET_NEUTRAL_MESSAGE);
  assert.equal(mailFiles().length, before + 1);
  const tokenRow = await prisma.passwordResetToken.findFirst({
    include: { user: { select: { login: true, status: true } } },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(tokenRow?.user.login, "qa.mixed.active");
  assert.equal(tokenRow?.user.status, "active");
});
});
