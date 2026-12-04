import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "./prisma";
import { effectiveDayplanOnly } from "./dayplan-only";
import { parsePermissions, readOnlyPermissions, type PermissionCode } from "./permissions";
import { activeSuspension } from "./suspension";
import { fullName } from "./names";
import { hashPassword, MIN_PASSWORD_LEN, randomToken, verifyPassword } from "./password";
import type { SessionUser } from "./types";
import { userCan } from "./types";
import { needs2fa, twoFactorPending } from "./privileges";

export type { SessionUser } from "./types";
export { userCan as can } from "./types";

export const SESSION_COOKIE = "vd_session";
export const DEVICE_COOKIE = "vd_device";
export const TRUST_DAYS = 90;
/** Срок сессии после входа по временному паролю (mustChangePassword), минуты. */
export const FORCE_CHANGE_SESSION_MINUTES = 30;


export async function deviceTrusted(userId: string, deviceId: string): Promise<boolean> {
  if (!userId || !deviceId || deviceId.length < 16) return false;
  const row = await prisma.trustedDevice.findUnique({
    where: { userId_deviceId: { userId, deviceId } },
  });
  if (!row) return false;
  if (row.expiresAt < new Date()) {
    await prisma.trustedDevice.delete({ where: { id: row.id } }).catch(() => {});
    return false;
  }
  return true;
}

export async function trustDevice(userId: string, deviceId: string, userAgent = "") {
  if (!userId || !deviceId || deviceId.length < 16) return;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TRUST_DAYS * 24 * 60 * 60 * 1000);
  await prisma.trustedDevice.upsert({
    where: { userId_deviceId: { userId, deviceId } },
    create: {
      userId,
      deviceId,
      userAgent: userAgent.slice(0, 300),
      lastUsedAt: now,
      expiresAt,
    },
    update: {
      userAgent: userAgent.slice(0, 300),
      lastUsedAt: now,
      expiresAt,
    },
  });
}

export async function forgetTrustedDevices(userId: string, deviceId?: string) {
  if (deviceId) {
    await prisma.trustedDevice.deleteMany({ where: { userId, deviceId } });
    return;
  }
  await prisma.trustedDevice.deleteMany({ where: { userId } });
}

export async function complete2fa(opts: {
  token: string;
  userId: string;
  deviceId: string;
  userAgent?: string;
  remember?: boolean;
}) {
  const row = await prisma.session.findUnique({
    where: { token: opts.token },
    select: { rememberDevice: true },
  });
  const remember = opts.remember ?? row?.rememberDevice ?? false;
  await prisma.session.updateMany({
    where: { token: opts.token },
    data: { totpOk: true, rememberDevice: remember },
  });
  if (remember) await trustDevice(opts.userId, opts.deviceId, opts.userAgent || "");
}

function toUser(row: {
  id: string;
  login: string;
  lastName: string;
  firstName: string;
  middleName: string;
  phone: string;
  email: string;
  mustChangePassword: boolean;
  totpEnabled?: boolean;
  photoFileId: string;
  departmentId: string | null;
  positionId: string | null;
  status: string;
  prodScope: string;
  role: { id: string; code: string; name: string; permissions: string };
  department: { name: string } | null;
  position: { name: string } | null;
  extraDepts?: { departmentId: string; department: { name: string } }[];
  dayplanOnly?: { dept: string } | null;
}): SessionUser {
  const extra = row.extraDepts || [];
  return {
    id: row.id,
    login: row.login,
    lastName: row.lastName,
    firstName: row.firstName,
    middleName: row.middleName,
    fullName: fullName(row),
    phone: row.phone,
    email: row.email,
    roleId: row.role.id,
    roleCode: row.role.code,
    roleName: row.role.name,
    permissions: parsePermissions(row.role.permissions),
    mustChangePassword: row.mustChangePassword,
    totpEnabled: Boolean(row.totpEnabled),
    totpOk: true,
    photoFileId: row.photoFileId,
    departmentId: row.departmentId,
    departmentName: row.department?.name ?? null,
    extraDeptIds: extra.map((x) => x.departmentId),
    extraDeptNames: extra.map((x) => x.department.name),
    positionId: row.positionId,
    positionName: row.position?.name ?? null,
    status: row.status,
    prodScope: row.prodScope || "",
    dayplanOnly: effectiveDayplanOnly(row.role.code, row.dayplanOnly?.dept),
  };
}

export async function getSession(): Promise<{ token: string; user: SessionUser } | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { token },
    include: {
      user: {
        include: { role: true, department: true, position: true, extraDepts: { include: { department: true } }, dayplanOnly: true },
      },
    },
  });
  if (!session) return null;
  if (session.expiresAt < new Date()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  if (session.user.deletedAt || session.user.status !== "active") return null;
  const user = toUser(session.user);
  user.totpOk = session.totpOk;
  const susp = await activeSuspension(user.id);
  if (susp) {
    user.suspension = susp;
    if (susp.readOnly) user.permissions = readOnlyPermissions(user.permissions);
  }
  const pending = session.user.mustChangePassword || twoFactorPending(user);
  if (pending) {
    const path = (await headers()).get("x-vd-path") || "";
    const authOk =
      path.startsWith("/api/auth/password") ||
      path.startsWith("/api/auth/logout") ||
      path.startsWith("/api/auth/switch") ||
      path.startsWith("/api/auth/accounts") ||
      path.startsWith("/api/auth/2fa");
    if (!authOk && (!path || path.startsWith("/api/"))) return null;
  }
  if (Date.now() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    await prisma.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date() },
    });
  }
  return { token: session.token, user };
}

/**
 * Пользователь по id в том же виде, что в getSession() (роль, права, отстранение) — для /api/canvas/ws-internal/restore,
 * где сессии нет, а роль проверяется через canvasRoleFor по userId от сайдкара. null — удалён/не активен.
 */
export async function sessionUserById(userId: string): Promise<SessionUser | null> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true, department: true, position: true, extraDepts: { include: { department: true } } },
  });
  if (!row || row.deletedAt || row.status !== "active") return null;
  const user = toUser(row);
  const susp = await activeSuspension(user.id);
  if (susp) {
    user.suspension = susp;
    if (susp.readOnly) user.permissions = readOnlyPermissions(user.permissions);
  }
  return user;
}

export async function requireUser(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.user.mustChangePassword) redirect("/change-password");
  if (needs2fa(session.user) && !session.user.totpEnabled) redirect("/setup-2fa");
  if (needs2fa(session.user) && session.user.totpEnabled && !session.user.totpOk) redirect("/login/2fa");
  return session.user;
}

export async function requirePermission(code: PermissionCode): Promise<SessionUser> {
  const user = await requireUser();
  if (!userCan(user, code)) {
    redirect("/forbidden");
  }
  return user;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "";
}

export async function createSession(
  userId: string,
  ip: string,
  userAgent: string,
  deviceId = "",
  totpOk = true,
  rememberDevice = false,
  ttlMs?: number,
) {
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
  const days = ttlMs
    ? ttlMs / (24 * 60 * 60 * 1000)
    : settings?.sessionDays || 30;
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      token,
      userId,
      ip,
      userAgent: userAgent.slice(0, 300),
      expiresAt,
      deviceId,
      totpOk,
      rememberDevice,
    },
  });
  return { token, days };
}

export async function loginWithPassword(
  login: string,
  password: string,
  ip: string,
  userAgent: string,
  deviceId = "",
  remember = false,
) {
  const user = await prisma.user.findFirst({
    where: { login: login.trim(), deletedAt: null },
    include: { role: true, department: true, position: true, extraDepts: { include: { department: true } } },
  });
  if (!user || user.status !== "active") return { error: "Неверный логин или пароль" as const };
  if (!verifyPassword(password, user.passwordHash)) return { error: "Неверный логин или пароль" as const };
  const mapped = toUser(user);
  const privileged = needs2fa(mapped);
  const trusted = privileged && (await deviceTrusted(user.id, deviceId));
  const totpOk = !privileged || trusted;
  const ttlMs = user.mustChangePassword
    ? FORCE_CHANGE_SESSION_MINUTES * 60 * 1000
    : undefined;
  const session = await createSession(user.id, ip, userAgent, deviceId, totpOk, remember, ttlMs);
  mapped.totpOk = totpOk;
  if (trusted) await trustDevice(user.id, deviceId, userAgent);
  return { token: session.token, days: session.days, user: mapped };
}

export async function changePassword(
  userId: string,
  current: string,
  next: string,
  keepToken?: string,
  confirm?: string,
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return { error: "Пользователь не найден" as const };
  const nextPwd = next.trim();
  if (confirm !== undefined && confirm.trim() !== nextPwd) {
    return { error: "Пароли не совпадают" as const };
  }
  if (nextPwd.length < MIN_PASSWORD_LEN) {
    return { error: `Новый пароль — минимум ${MIN_PASSWORD_LEN} символов` as const };
  }
  if (user.mustChangePassword) {
    // Вход по временному паролю уже подтвердил личность; поле «текущий» не требуется.
    if (verifyPassword(nextPwd, user.passwordHash)) {
      return { error: "Новый пароль должен отличаться от временного" as const };
    }
  } else {
    if (!verifyPassword(current, user.passwordHash)) return { error: "Текущий пароль неверный" as const };
    if (verifyPassword(nextPwd, user.passwordHash)) {
      return { error: "Новый пароль должен отличаться от текущего" as const };
    }
  }
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: hashPassword(nextPwd), mustChangePassword: false },
  });
  await prisma.session.deleteMany({
    where: keepToken ? { userId, token: { not: keepToken } } : { userId },
  });
  return { ok: true as const };
}

export type SavedAccount = {
  token: string;
  userId: string;
  login: string;
  fullName: string;
  roleName: string;
};

export async function accountFromToken(token: string): Promise<SavedAccount | null> {
  const session = await prisma.session.findUnique({
    where: { token },
    include: { user: { include: { role: true } } },
  });
  if (!session || session.expiresAt < new Date()) return null;
  if (session.user.deletedAt || session.user.status !== "active") return null;
  return {
    token,
    userId: session.user.id,
    login: session.user.login,
    fullName: fullName(session.user),
    roleName: session.user.role.name,
  };
}
