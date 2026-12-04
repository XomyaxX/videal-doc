import { prisma } from "./prisma";
import { sendWebPushToUser } from "./push";
import { sendMail, siteUrl } from "./mail";
import { suspendedUserIds } from "./suspension";
import { parsePermissions } from "./permissions";
import type { SessionUser } from "./types";

import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES } from "./support-labels";
export { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES };
export type SupportStatus = keyof typeof SUPPORT_STATUSES;
export const CLOSED: string[] = ["done", "cancelled"];

export function supportEnabled() {
  const v = (process.env.SUPPORT_TICKETS_ENABLED ?? "1").trim().toLowerCase();
  return !(v === "0" || v === "false" || v === "off" || v === "no");
}

export function isCategory(v: unknown): v is keyof typeof SUPPORT_CATEGORIES {
  return typeof v === "string" && v in SUPPORT_CATEGORIES;
}
export function isPriority(v: unknown): v is keyof typeof SUPPORT_PRIORITIES {
  return typeof v === "string" && v in SUPPORT_PRIORITIES;
}
export function isStatus(v: unknown): v is SupportStatus {
  return typeof v === "string" && v in SUPPORT_STATUSES;
}

const TRANSITIONS: Record<string, string[]> = {
  open: ["in_progress", "waiting", "done", "cancelled"],
  in_progress: ["waiting", "done", "cancelled"],
  waiting: ["in_progress", "done", "cancelled"],
  done: ["open"],
  cancelled: ["open"],
};
export function canTransition(from: string, to: string) {
  return (TRANSITIONS[from] || []).includes(to);
}

/** Явный email-получатель для владельцев очереди (SupportConfig.notifyEmail); User.email не трогаем. */
export async function supportNotifyEmail(): Promise<string | null> {
  try {
    const row = await prisma.supportConfig.findUnique({ where: { id: "default" }, select: { notifyEmail: true } });
    const v = (row?.notifyEmail || "").trim();
    return v.includes("@") ? v : null;
  } catch {
    return null;
  }
}

/** Дефолтный исполнитель: первый активный не отстранённый владелец из SupportConfig. */
export async function defaultAssigneeId(): Promise<string | null> {
  const ids = await supportOwnerIds();
  for (const id of ids) {
    const ok = await filterRecipients([id], "");
    if (ok.length) return id;
  }
  return null;
}

export async function supportOwnerIds(): Promise<string[]> {
  try {
    const row = await prisma.supportConfig.findUnique({ where: { id: "default" } });
    return row ? parsePermissions(row.ownerUserIds) : [];
  } catch {
    return [];
  }
}

/** Ведёт очередь: superadmin/admin, permission support.manage или владелец из SupportConfig. Отстранённый — нет. */
export async function canManageSupport(user: SessionUser): Promise<boolean> {
  if (user.suspension) return false;
  if (user.roleCode === "superadmin" || user.roleCode === "admin") return true;
  if (user.permissions.includes("support.manage")) return true;
  return (await supportOwnerIds()).includes(user.id);
}

/** Отстранённый не может быть актёром (создавать/комментировать/менять). */
export function actorBlocked(user: SessionUser): string | null {
  if (user.status !== "active") return "Учётная запись неактивна";
  if (user.suspension) return "Вы отстранены — действия с IT-заявками недоступны";
  return null;
}

/** Оставляет только активных, не удалённых, не отстранённых, и не актёра. */
export async function filterRecipients(ids: (string | null | undefined)[], actorId: string): Promise<string[]> {
  const uniq = [...new Set(ids.filter((x): x is string => Boolean(x) && x !== actorId))];
  if (!uniq.length) return [];
  const [rows, susp] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: uniq }, deletedAt: null, status: "active" }, select: { id: true } }),
    suspendedUserIds(),
  ]);
  return rows.map((r) => r.id).filter((id) => !susp.has(id));
}

/** Получатели «новая заявка»: владельцы из SupportConfig + явные держатели support.manage; иначе — superadmin. */
export async function newTicketRecipients(): Promise<string[]> {
  const owners = await supportOwnerIds();
  const roles = await prisma.role.findMany({ select: { id: true, code: true, permissions: true } });
  const permRoleIds = roles.filter((r) => parsePermissions(r.permissions).includes("support.manage")).map((r) => r.id);
  const permUsers = permRoleIds.length
    ? await prisma.user.findMany({ where: { roleId: { in: permRoleIds }, deletedAt: null }, select: { id: true } })
    : [];
  const ids = [...owners, ...permUsers.map((u) => u.id)];
  if (ids.length) return ids;
  const sa = roles.filter((r) => r.code === "superadmin").map((r) => r.id);
  const su = await prisma.user.findMany({ where: { roleId: { in: sa }, deletedAt: null }, select: { id: true } });
  return su.map((u) => u.id);
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** in-app (+web push) всегда, email — если withMail и у пользователя есть email. Ошибки почты не пробрасываются. */
export async function supportNotify(userIds: string[], p: { title: string; body?: string; link: string; withMail?: boolean; urgent?: boolean }) {
  for (const userId of userIds) {
    try {
      // Не через notify(): там своя email-копия для АХО/руководителей — была бы двойная почта.
      const urgency = p.urgent ? "urgent" : "normal";
      const row = await prisma.notification.create({
        data: { userId, title: p.title, body: p.body || "", link: p.link, urgency },
      });
      void sendWebPushToUser(userId, { title: p.title, body: p.body || "", link: p.link, urgency, id: row.id }).catch((e) =>
        console.error("support.push", e),
      );
    } catch (e) {
      console.error("support.notify", e);
    }
    if (!p.withMail) continue;
    void (async () => {
      const [u, owners, ownerMail] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
        supportOwnerIds(),
        supportNotifyEmail(),
      ]);
      const to = owners.includes(userId) && ownerMail ? ownerMail : u?.email;
      if (!to) return;
      const href = siteUrl(p.link);
      const res = await sendMail({
        to,
        subject: `Видеал.Док: ${p.title}`,
        text: `${[p.title, p.body].filter(Boolean).join("\n")}\n\n${href}`,
        html: `<p>${esc(p.title)}${p.body ? `<br>${esc(p.body)}` : ""}</p><p><a href="${esc(href)}">Открыть заявку</a></p>`,
      });
      if (!res.ok) console.error("support.mail", res.error);
    })().catch((e) => console.error("support.mail", e));
  }
}

export function ticketVisibleWhere(user: SessionUser, manage: boolean) {
  return manage ? {} : { createdById: user.id };
}

/** Бейдж меню: manage — число open; обычный — свои незакрытые. */
export async function supportBadge(user: SessionUser): Promise<number> {
  if (!supportEnabled()) return 0;
  try {
    if (await canManageSupport(user)) return await prisma.supportTicket.count({ where: { status: "open" } });
    return await prisma.supportTicket.count({ where: { createdById: user.id, status: { notIn: CLOSED } } });
  } catch (e) {
    console.error("support.badge", e);
    return 0;
  }
}
