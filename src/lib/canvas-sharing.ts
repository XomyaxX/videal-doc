/**
 * «Поделиться» (бриф modules/sharing, SCHEMA v1.3 §3.6, v1.2 §3.3): участники, общий доступ, передача владения,
 * избранное. Права: список участников — viewer+; добавить/сменить/удалить — editor+ (editor не выдаёт выше своей);
 * видимость и ссылка — только owner; передача — owner (в т.ч. canvas.manage).
 * После каждого изменения доступа: revokeCanvasSessions(fileId) (сайдкар переспрашивает ws-auth) и AuditLog canvas.share.*.
 * Email не отправляется (in-app — только для отложенных @упоминаний, см. notifyPendingMentions).
 */
import { audit } from "./audit";
import { sessionUserById } from "./auth";
import { CanvasError, canvasAccess, canvasRoleForRow, requireCanvasRole } from "./canvas";
import { canGrant, DEPARTMENT_SHARE_DENIED, departmentShareAllowed, roleAtLeast, transferBlockReason, type CanvasRole, type MemberRole } from "./canvas-access";
import { notifyInAppAndPush } from "./canvas-notify";
import { activePeopleByIds, type CanvasPerson } from "./canvas-people";
import { revokeCanvasAccessSoon } from "./canvas-revoke";
import { fullName } from "./names";
import { prisma } from "./prisma";
import type { SessionUser } from "./types";

export type CanvasMemberDto = CanvasPerson & { role: CanvasRole; isOwner: boolean; addedAt: string | null };

export type SharingDto = {
  fileId: string;
  title: string;
  myRole: CanvasRole;
  visibility: string;
  departmentId: string | null;
  departmentName: string;
  departmentRole: string;
  linkAccess: string;
  myDepartmentId: string | null;
  myDepartmentName: string;
  owner: CanvasPerson | null;
  members: CanvasMemberDto[];
};

function revokeAndAudit(user: SessionUser, fileId: string, action: string, details: string, ip: string, userId?: string) {
  revokeCanvasAccessSoon({ fileId, userId: userId ?? null });
  return audit({ userId: user.id, action, entity: "canvas", entityId: fileId, details: details.slice(0, 500), ip });
}

export async function getSharing(user: SessionUser, fileId: string, ip = ""): Promise<SharingDto> {
  const { row, role } = await requireCanvasRole(user, fileId, "viewer", { ip });
  const members = await prisma.canvasMember.findMany({ where: { fileId }, orderBy: { createdAt: "asc" } });
  const people = await activePeopleByIds([...(row.ownerId ? [row.ownerId] : []), ...members.map((m) => m.userId)]);
  const list: CanvasMemberDto[] = [];
  for (const m of members) {
    if (m.userId === row.ownerId) continue; // владелец показывается отдельно (owner-строка фазы 1)
    const p = people.get(m.userId);
    if (!p) continue; // уволенные не показываются (доступ им и так закрыт сессиями)
    list.push({ ...p, role: (m.role === "owner" ? "editor" : m.role) as CanvasRole, isOwner: false, addedAt: m.createdAt.toISOString() });
  }
  return {
    fileId,
    title: row.title,
    myRole: role,
    visibility: row.visibility,
    departmentId: row.departmentId,
    departmentName: row.department?.name ?? "",
    departmentRole: row.departmentRole,
    linkAccess: row.linkAccess === "edit" ? "comment" : row.linkAccess,
    myDepartmentId: user.departmentId,
    myDepartmentName: user.departmentName ?? "",
    owner: row.ownerId ? (people.get(row.ownerId) ?? null) : null,
    members: list,
  };
}

/** Отложенные @упоминания: человек был упомянут без доступа и теперь добавлен — шлём in-app + push. */
async function notifyPendingMentions(fileId: string, userId: string, title: string) {
  const pending = await prisma.canvasCommentMention.findMany({
    where: { userId, notifiedAt: null, comment: { fileId, deletedAt: null } },
    include: { comment: { select: { threadId: true, body: true, author: { select: { lastName: true, firstName: true, middleName: true } } } } },
    take: 20,
  });
  for (const m of pending) {
    await notifyInAppAndPush({
      userId,
      title: `Вас упомянули в холсте «${title}»`,
      body: `${m.comment.author ? fullName(m.comment.author) : "Сотрудник"}: ${m.comment.body.slice(0, 140)}`,
      link: `/canvas/${fileId}?comment=${m.comment.threadId}`,
    });
    await prisma.canvasCommentMention.update({ where: { commentId_userId: { commentId: m.commentId, userId } }, data: { notifiedAt: new Date() } });
  }
  return pending.length;
}

export async function addMember(user: SessionUser, fileId: string, input: { userId: string; role: MemberRole }, ip: string) {
  const { row, role } = await requireCanvasRole(user, fileId, "editor", { ip });
  if (!canGrant(role, input.role)) throw new CanvasError(403, "Нельзя выдать роль выше своей");
  if (input.userId === row.ownerId) throw new CanvasError(400, "Это владелец холста");
  const target = await sessionUserById(input.userId);
  const people = await activePeopleByIds([input.userId]);
  if (!target || !people.get(input.userId)) throw new CanvasError(400, "Можно добавить только работающего сотрудника");
  await prisma.canvasMember.upsert({
    where: { fileId_userId: { fileId, userId: input.userId } },
    create: { fileId, userId: input.userId, role: input.role, addedById: user.id },
    update: { role: input.role },
  });
  await revokeAndAudit(user, fileId, "canvas.share.member.add", `${input.userId} ${input.role}`, ip, input.userId);
  const notified = await notifyPendingMentions(fileId, input.userId, row.title);
  // Предупреждение: у сотрудника нет права раздела (canvas.view) — роль появится, но открыть он не сможет.
  const eff = await canvasRoleForRow(target, row);
  // editor без canvas.edit понижается до commenter (правило 4) — говорим об этом, а не молча.
  const warning = !eff.role
    ? "У сотрудника нет доступа к разделу «Холст» (canvas.view)"
    : input.role === "editor" && !(await canvasAccess(target)).edit
      ? "У сотрудника нет права редактирования (canvas.edit) — он сможет только комментировать"
      : null;
  return { notifiedMentions: notified, effectiveRole: eff.role, warning };
}

export async function updateMember(user: SessionUser, fileId: string, userId: string, input: { role: MemberRole }, ip: string) {
  const { row, role } = await requireCanvasRole(user, fileId, "editor", { ip });
  if (userId === row.ownerId) throw new CanvasError(400, "Роль владельца не меняется — передайте владение");
  const m = await prisma.canvasMember.findUnique({ where: { fileId_userId: { fileId, userId } } });
  if (!m) throw new CanvasError(404, "Участник не найден");
  if (!canGrant(role, input.role)) throw new CanvasError(403, "Нельзя выдать роль выше своей");
  await prisma.canvasMember.update({ where: { fileId_userId: { fileId, userId } }, data: { role: input.role } });
  await revokeAndAudit(user, fileId, "canvas.share.member.role", `${userId} ${m.role}→${input.role}`, ip, userId);
}

export async function removeMember(user: SessionUser, fileId: string, userId: string, ip: string) {
  const { row } = await requireCanvasRole(user, fileId, userId === user.id ? "viewer" : "editor", { ip }); // выйти из холста может каждый
  if (userId === row.ownerId) throw new CanvasError(400, "Владельца удалить нельзя");
  const m = await prisma.canvasMember.findUnique({ where: { fileId_userId: { fileId, userId } } });
  if (!m) throw new CanvasError(404, "Участник не найден");
  await prisma.canvasMember.delete({ where: { fileId_userId: { fileId, userId } } });
  await revokeAndAudit(user, fileId, "canvas.share.member.remove", `${userId} ${m.role}`, ip, userId);
}

export async function updateSharing(
  user: SessionUser,
  fileId: string,
  input: { visibility?: "private" | "department" | "crm"; departmentId?: string | null; departmentRole?: "viewer" | "commenter"; linkAccess?: "none" | "view" | "comment" },
  ip: string,
) {
  const { row } = await requireCanvasRole(user, fileId, "owner", { ip });
  if (input.visibility === "crm" && row.visibility !== "crm") {
    // Режим совместимости — только для холстов до v1.3; новые в него не переводятся.
    throw new CanvasError(400, "Режим «виден всем» остался только у старых холстов");
  }
  let departmentId = input.departmentId === undefined ? row.departmentId : input.departmentId;
  const visibility = input.visibility ?? row.visibility;
  if (visibility === "department") {
    if (!departmentId) departmentId = user.departmentId;
    if (!departmentId) throw new CanvasError(400, "Не указан отдел");
    const dep = await prisma.department.findFirst({ where: { id: departmentId, deletedAt: null }, select: { id: true } });
    if (!dep) throw new CanvasError(400, "Отдел не найден");
    // QA BUG-21-02: те же правила, что при создании — только свой отдел (canvas.manage — любой).
    const actor = { departmentId: user.departmentId, manage: (await canvasAccess(user)).manage };
    if (!departmentShareAllowed(actor, row, { visibility, departmentId })) throw new CanvasError(403, DEPARTMENT_SHARE_DENIED);
  }
  const data = {
    visibility,
    departmentId,
    ...(input.departmentRole ? { departmentRole: input.departmentRole } : {}),
    ...(input.linkAccess ? { linkAccess: input.linkAccess } : {}),
  };
  await prisma.canvasFile.update({ where: { id: fileId }, data });
  await revokeAndAudit(user, fileId, "canvas.share.visibility", `${row.visibility}→${visibility} dept=${departmentId ?? ""} ${input.departmentRole ?? row.departmentRole} link=${input.linkAccess ?? row.linkAccess}`, ip);
}

export async function transferOwnership(user: SessionUser, fileId: string, newOwnerId: string, ip: string) {
  const { row } = await requireCanvasRole(user, fileId, "owner", { ip });
  if (newOwnerId === row.ownerId) return;
  // Получатель: активный сотрудник (sessionUserById: не удалён, status=active; dismissed/blocked → null),
  // видит раздел (canvas.view) и может править (canvas.edit) — иначе 400 с кодом причины (QA BUG-21-01).
  const people = await activePeopleByIds([newOwnerId]);
  const target = people.get(newOwnerId) ? await sessionUserById(newOwnerId) : null;
  const block = transferBlockReason(target ? await canvasAccess(target) : null);
  if (block) throw new CanvasError(400, block.message, { code: block.code });
  await prisma.$transaction(async (tx) => {
    await tx.canvasFile.update({ where: { id: fileId }, data: { ownerId: newOwnerId } });
    // Новый владелец — не участник; прежний владелец остаётся редактором (если был владельцем по ownerId).
    await tx.canvasMember.deleteMany({ where: { fileId, userId: newOwnerId } });
    if (row.ownerId) {
      await tx.canvasMember.upsert({
        where: { fileId_userId: { fileId, userId: row.ownerId } },
        create: { fileId, userId: row.ownerId, role: "editor", addedById: user.id },
        update: { role: "editor" },
      });
    }
  });
  await revokeAndAudit(user, fileId, "canvas.share.transfer", `${row.ownerId ?? ""}→${newOwnerId}`, ip);
}

export async function setFavorite(user: SessionUser, fileId: string, on: boolean, ip = "") {
  await requireCanvasRole(user, fileId, "viewer", { ip });
  if (on) {
    await prisma.canvasFavorite.upsert({ where: { userId_fileId: { userId: user.id, fileId } }, create: { userId: user.id, fileId }, update: {} });
  } else {
    await prisma.canvasFavorite.deleteMany({ where: { userId: user.id, fileId } });
  }
}

/** Есть ли у сотрудника доступ к файлу (для @упоминаний: «нет доступа» → предложить «добавить комментатором»). */
export async function hasFileAccess(userId: string, row: Parameters<typeof canvasRoleForRow>[1]): Promise<CanvasRole | null> {
  const u = await sessionUserById(userId);
  if (!u) return null;
  return (await canvasRoleForRow(u, row)).role;
}

export { roleAtLeast };
