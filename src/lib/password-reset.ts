import { createHash } from "crypto";
import { prisma } from "./prisma";
import { audit } from "./audit";
import { sendMail, siteUrl } from "./mail";
import { forgetTrustedDevices } from "./auth";
import { hashPassword, MIN_PASSWORD_LEN, randomToken, verifyPassword } from "./password";

export const RESET_TOKEN_TTL_MINUTES = 30;
export const RESET_REQUESTS_PER_HOUR = 3;
export const RESET_NEUTRAL_MESSAGE =
  "Если такой аккаунт есть в системе, мы отправили ссылку для сброса пароля на почту, указанную в профиле. Ссылка действует 30 минут.";

export function hashResetToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

export function identHash(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase(), "utf8").digest("hex");
}

function normalizeIdent(raw: string): string {
  return raw.trim();
}

type RequestResult = "sent" | "ineligible" | "unknown" | "rate_limited" | "ambiguous";

async function recordRequest(opts: {
  ip: string;
  userId?: string | null;
  ident: string;
  result: RequestResult;
}) {
  await prisma.passwordResetRequest.create({
    data: {
      ip: opts.ip || "unknown",
      userId: opts.userId || null,
      identHash: identHash(opts.ident),
      result: opts.result,
    },
  });
}

async function tooManyRequests(opts: { ip: string; userId?: string | null }): Promise<boolean> {
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const ipCount = await prisma.passwordResetRequest.count({
    where: { ip: opts.ip || "unknown", createdAt: { gt: since } },
  });
  if (ipCount >= RESET_REQUESTS_PER_HOUR) return true;
  if (opts.userId) {
    const userCount = await prisma.passwordResetRequest.count({
      where: { userId: opts.userId, createdAt: { gt: since } },
    });
    if (userCount >= RESET_REQUESTS_PER_HOUR) return true;
  }
  return false;
}

export function isEligibleForReset(user: {
  email: string;
  status: string;
  deletedAt: Date | null;
}): boolean {
  if (user.deletedAt) return false;
  if (user.status !== "active") return false;
  if (!user.email.trim() || !user.email.includes("@")) return false;
  return true;
}

async function findResetTarget(ident: string) {
  const login = ident.toLowerCase();
  const byLogin = await prisma.user.findFirst({
    where: { OR: [{ login }, { login: ident }] },
    select: { id: true, login: true, email: true, status: true, deletedAt: true, firstName: true },
  });
  if (byLogin) return { kind: "one" as const, user: byLogin };
  if (!ident.includes("@")) return { kind: "none" as const, user: null };
  const email = ident.toLowerCase();
  const matches = (
    await prisma.user.findMany({
      where: { email: { not: "" } },
      select: { id: true, login: true, email: true, status: true, deletedAt: true, firstName: true },
    })
  ).filter((r) => r.email.trim().toLowerCase() === email);
  if (matches.length === 0) return { kind: "none" as const, user: null };
  const eligible = matches.filter(isEligibleForReset);
  if (eligible.length > 1) return { kind: "ambiguous" as const, user: null };
  if (eligible.length === 1) return { kind: "one" as const, user: eligible[0] };
  return { kind: "one" as const, user: matches[0] };
}

async function sendResetMail(user: { id: string; email: string; firstName: string }, rawToken: string) {
  const link = siteUrl(`/reset-password?token=${rawToken}`);
  const text = [
    `Здравствуйте${user.firstName ? `, ${user.firstName}` : ""}!`,
    "",
    "Вы запросили сброс пароля в Видеал.Док.",
    "Если это были вы, откройте ссылку (она действует 30 минут и сработает только один раз):",
    link,
    "",
    "Если вы не просили сброс, просто проигнорируйте это письмо — пароль не изменится.",
  ].join("\n");
  return sendMail({
    to: user.email,
    subject: "Сброс пароля в Видеал.Док",
    text,
    html: `<p>Здравствуйте${user.firstName ? `, ${user.firstName}` : ""}!</p>
<p>Вы запросили сброс пароля в Видеал.Док. Если это были вы, откройте ссылку — она действует 30 минут и сработает только один раз:</p>
<p><a href="${link}">${link}</a></p>
<p>Если вы не просили сброс, просто проигнорируйте это письмо — пароль не изменится.</p>`,
  });
}

async function sendPasswordChangedNotice(user: { email: string; firstName: string }) {
  if (!user.email.trim()) return;
  const text = [
    `Здравствуйте${user.firstName ? `, ${user.firstName}` : ""}!`,
    "",
    "Пароль в Видеал.Док был изменён.",
    "Если это были не вы, сразу напишите администратору студии.",
  ].join("\n");
  await sendMail({
    to: user.email,
    subject: "Пароль в Видеал.Док изменён",
    text,
    html: `<p>Здравствуйте${user.firstName ? `, ${user.firstName}` : ""}!</p>
<p>Пароль в Видеал.Док был изменён. Если это были не вы, сразу напишите администратору студии.</p>`,
  });
}

export async function requestPasswordReset(opts: { ident: string; ip: string }): Promise<{ message: string }> {
  const ident = normalizeIdent(opts.ident);
  const ip = opts.ip || "unknown";
  if (!ident) return { message: RESET_NEUTRAL_MESSAGE };

  if (await tooManyRequests({ ip })) {
    await recordRequest({ ip, ident, result: "rate_limited" });
    await audit({
      action: "password.reset_request",
      entity: "user",
      details: "rate_limited:ip",
      ip,
    });
    return { message: RESET_NEUTRAL_MESSAGE };
  }

  const found = await findResetTarget(ident);
  const user = found.user;

  if (found.kind === "ambiguous") {
    await recordRequest({ ip, ident, result: "ambiguous" });
    await audit({ action: "password.reset_request", entity: "user", details: "ambiguous", ip });
    return { message: RESET_NEUTRAL_MESSAGE };
  }

  if (!user) {
    await recordRequest({ ip, ident, result: "unknown" });
    await audit({ action: "password.reset_request", entity: "user", details: "unknown", ip });
    return { message: RESET_NEUTRAL_MESSAGE };
  }

  if (await tooManyRequests({ ip, userId: user.id })) {
    await recordRequest({ ip, userId: user.id, ident, result: "rate_limited" });
    await audit({
      userId: user.id,
      action: "password.reset_request",
      entity: "user",
      entityId: user.id,
      details: "rate_limited:user",
      ip,
    });
    return { message: RESET_NEUTRAL_MESSAGE };
  }

  if (!isEligibleForReset(user)) {
    await recordRequest({ ip, userId: user.id, ident, result: "ineligible" });
    await audit({
      userId: user.id,
      action: "password.reset_request",
      entity: "user",
      entityId: user.id,
      details: "ineligible",
      ip,
    });
    return { message: RESET_NEUTRAL_MESSAGE };
  }

  await prisma.passwordResetToken.updateMany({
    where: { userId: user.id, usedAt: null },
    data: { usedAt: new Date() },
  });

  const raw = randomToken(32);
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000);
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashResetToken(raw),
      expiresAt,
      requestIp: ip,
    },
  });

  const mailed = await sendResetMail(user, raw);
  await recordRequest({ ip, userId: user.id, ident, result: mailed.ok ? "sent" : "sent" });
  await audit({
    userId: user.id,
    action: "password.reset_request",
    entity: "user",
    entityId: user.id,
    details: mailed.ok ? "sent" : `mail_failed:${mailed.error || "error"}`,
    ip,
  });
  return { message: RESET_NEUTRAL_MESSAGE };
}

export async function completePasswordReset(opts: {
  token: string;
  next: string;
  confirm: string;
  ip: string;
}): Promise<{ ok: true } | { error: string }> {
  const raw = opts.token.trim();
  const nextPwd = opts.next.trim();
  if (!raw) return { error: "Ссылка недействительна или уже использована" };
  if (opts.confirm.trim() !== nextPwd) return { error: "Пароли не совпадают" };
  if (nextPwd.length < MIN_PASSWORD_LEN) {
    return { error: `Новый пароль — минимум ${MIN_PASSWORD_LEN} символов` };
  }

  const tokenHash = hashResetToken(raw);
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, email: true, firstName: true, passwordHash: true, status: true, deletedAt: true } } },
  });
  if (!row || row.usedAt || row.expiresAt < new Date() || !isEligibleForReset(row.user)) {
    await audit({
      action: "password.reset_reject",
      entity: "user",
      entityId: row?.userId,
      details: !row ? "invalid" : row.usedAt ? "used" : row.expiresAt < new Date() ? "expired" : "ineligible",
      ip: opts.ip,
    });
    return { error: "Ссылка недействительна или уже использована" };
  }
  if (verifyPassword(nextPwd, row.user.passwordHash)) {
    return { error: "Новый пароль должен отличаться от текущего" };
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: row.userId },
      data: { passwordHash: hashPassword(nextPwd), mustChangePassword: false },
    }),
    prisma.passwordResetToken.update({
      where: { id: row.id },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.updateMany({
      where: { userId: row.userId, usedAt: null, id: { not: row.id } },
      data: { usedAt: new Date() },
    }),
    prisma.session.deleteMany({ where: { userId: row.userId } }),
  ]);
  await forgetTrustedDevices(row.userId);
  await audit({
    userId: row.userId,
    action: "password.reset_complete",
    entity: "user",
    entityId: row.userId,
    ip: opts.ip,
  });
  await sendPasswordChangedNotice(row.user);
  return { ok: true };
}
