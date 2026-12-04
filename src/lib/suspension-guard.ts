import { prisma } from "./prisma";
import { userCan, type SessionUser } from "./types";

/** Who may suspend / lift a target. Returns error text or null. */
export async function suspendBlocked(actor: SessionUser, targetId: string): Promise<string | null> {
  if (actor.suspension?.readOnly) return "Вы отстранены, доступен только просмотр";
  if (!userCan(actor, "users.suspend")) return "Нет права отстранять сотрудников";
  if (actor.roleCode === "sublead") return "Субруководитель не может отстранять";
  if (targetId === actor.id) return "Нельзя отстранить или снять отстранение с себя";
  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, deletedAt: true, managerId: true, departmentId: true, role: { select: { code: true } } },
  });
  if (!target || target.deletedAt) return "Сотрудник не найден";
  if (target.role.code === "superadmin" && actor.roleCode !== "superadmin") return "Нельзя отстранить супер-администратора";
  if (actor.roleCode === "superadmin" || actor.roleCode === "admin") return null;
  // manager («Руководитель») и прочие с правом — только своих людей
  const own =
    target.managerId === actor.id ||
    (actor.prodScope === "dept" && Boolean(actor.departmentId) && target.departmentId === actor.departmentId);
  if (!own) return "Можно отстранять только своих сотрудников";
  return null;
}

export async function resolveActorName(id: string) {
  if (!id || id === "system") return "Система";
  const u = await prisma.user.findUnique({ where: { id }, select: { lastName: true, firstName: true } });
  return u ? `${u.lastName} ${u.firstName}`.trim() : id;
}
