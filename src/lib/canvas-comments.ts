/**
 * Комментарии «Холста» (SCHEMA v1.2 §3.2, PLAN §9.2): треды (threadId = id корня), ответы (parentId), пин к точке
 * или к узлу (anchor/dx/dy/pageId), «Решено» (resolvedAt/resolvedById), @упоминания (CanvasCommentMention),
 * вложения (CanvasCommentAttachment через files.ts, ≤ CANVAS_MAX_IMAGE_MB).
 * Права (роль на файл, canvas-access.ts): читать — viewer+; писать, отвечать — commenter+; «Решено» — автор корня ветки,
 * editor или owner (canResolveThread, 13.11 PLAN §9.2);
 * править и удалять — только автор (чужой → 403, в том числе для canvas.manage).
 * Упоминания: только активные сотрудники; уведомление — только колокольчик CRM (Notification), PUSH И EMAIL НЕТ.
 * Упомянутый без доступа доступа не получает: возвращается в noAccess, автору (editor/owner) UI предлагает
 * «Добавить комментатором?» (тот же POST /members). При добавлении — отложенное уведомление (canvas-sharing.ts).
 */
import { audit } from "./audit";
import { CanvasError, canvasRoleForRow, getCanvasFile, requireCanvasRole } from "./canvas";
import { roleAtLeast, type CanvasRole } from "./canvas-access";
import { CANVAS_COMMENT_EMAIL, notifyInAppAndPush } from "./canvas-notify";
import { activePeopleByIds, type CanvasPerson } from "./canvas-people";
import { sessionUserById } from "./auth";
import { assertInside, fileRoot, readFileHead, readStoredFile, saveUpload, sniffMime } from "./files";
import { adoptCanvasUpload, dbSize, type AssembledUpload } from "./canvas-upload";
import { asSize } from "./file-size";
import { formatMb } from "./canvas-media";
import { bumpCommentsRev } from "./canvas-live";
import { broadcastCommentsChanged } from "./canvas-yjs";

/** п.6: ревизия для мудборда (/live) + рассылка сайдкара для дизайна; не ждём. */
function commentsChanged(fileId: string) {
  bumpCommentsRev(fileId);
  void broadcastCommentsChanged(fileId);
}
import { stat } from "fs/promises";
import path from "path";
import { fullName, initials } from "./names";
import { prisma } from "./prisma";
import type { SessionUser } from "./types";

void CANVAS_COMMENT_EMAIL; // всегда false — писем о комментариях нет

const MAX_MENTIONS = 20;
const MAX_ATTACH = 5;
export const COMMENT_ATTACH_MAX_BYTES = Math.round(Math.max(1, Number(process.env.CANVAS_MAX_IMAGE_MB || 25) || 25) * 1024 * 1024);

export type CanvasCommentDto = {
  id: string;
  threadId: string;
  parentId: string | null;
  nodeId: string | null;
  anchor: string;
  dx: number | null;
  dy: number | null;
  pageId: string | null;
  x: number;
  y: number;
  body: string;
  authorId: string | null;
  authorName: string;
  authorInitials: string;
  authorAvatar: string | null;
  resolvedAt: string | null;
  resolvedByName: string;
  createdAt: string;
  editedAt: string | null;
  mentions: { userId: string; name: string }[];
  attachments: { id: string; name: string; mime: string; size: number }[];
};

const nameSel = { lastName: true, firstName: true, middleName: true } as const;

export async function listComments(fileId: string): Promise<CanvasCommentDto[]> {
  const rows = await prisma.canvasComment.findMany({
    where: { fileId, deletedAt: null },
    include: {
      author: { select: { ...nameSel, photoFileId: true } },
      resolvedBy: { select: nameSel },
      mentions: { include: { user: { select: nameSel } } },
      attachments: { select: { id: true, name: true, mime: true, size: true }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "asc" },
  });
  const alive = new Set(rows.map((r) => r.id));
  return rows
    .filter((c) => c.threadId === c.id || alive.has(c.threadId)) // ответы удалённого корня не показываем
    .map((c) => ({
      id: c.id,
      threadId: c.threadId,
      parentId: c.parentId,
      nodeId: c.nodeId,
      anchor: c.anchor,
      dx: c.dx,
      dy: c.dy,
      pageId: c.pageId,
      x: c.x,
      y: c.y,
      body: c.body,
      authorId: c.authorId,
      authorName: c.author ? fullName(c.author) : "",
      authorInitials: c.author ? initials(c.author) : "?",
      authorAvatar: c.author?.photoFileId ? `/api/files/${c.author.photoFileId}` : null,
      resolvedAt: c.resolvedAt ? c.resolvedAt.toISOString() : null,
      resolvedByName: c.resolvedBy ? fullName(c.resolvedBy) : "",
      createdAt: c.createdAt.toISOString(),
      editedAt: c.editedAt ? c.editedAt.toISOString() : null,
      mentions: c.mentions.map((m) => ({ userId: m.userId, name: fullName(m.user) })),
      attachments: c.attachments.map((a) => ({ ...a, size: asSize(a.size) })),
    }));
}

export type MentionResult = { notified: string[]; noAccess: CanvasPerson[] };

/** «Решено»: автор корня ветки, editor, owner (в т.ч. canvas.manage → owner). Экспорт для матрицы прав. */
export function canResolveThread(role: CanvasRole | null, rootAuthorId: string | null, userId: string): boolean {
  if (!roleAtLeast(role, "commenter")) return false;
  return roleAtLeast(role, "editor") || (Boolean(rootAuthorId) && rootAuthorId === userId);
}

/**
 * Кого из @упомянутых уведомлять: только активных, не себя, без повторов, у кого есть роль на файле.
 * Без доступа — noAccess (UI предлагает «добавить комментатором», доступ сам не выдаётся). Чистая функция для тестов.
 */
export function splitMentions(
  want: string[],
  me: string,
  active: Set<string>,
  already: Set<string>,
  roleOf: (id: string) => CanvasRole | null,
  max = MAX_MENTIONS,
): { notify: string[]; noAccess: string[] } {
  const ids = [...new Set(want)].filter((id) => id !== me).slice(0, max);
  const notify: string[] = [];
  const noAccess: string[] = [];
  for (const id of ids) {
    if (!active.has(id) || already.has(id)) continue;
    if (roleOf(id)) notify.push(id);
    else noAccess.push(id);
  }
  return { notify, noAccess };
}

/**
 * Записать упоминания и уведомить тех, у кого есть доступ к файлу. Остальные — noAccess (без автодоступа).
 * Уже упомянутые в этом комментарии повторно не уведомляются.
 */
async function processMentions(user: SessionUser, fileId: string, commentId: string, threadId: string, body: string, ids: string[]): Promise<MentionResult> {
  const out: MentionResult = { notified: [], noAccess: [] };
  const want = [...new Set(ids)].filter((id) => id !== user.id).slice(0, MAX_MENTIONS);
  if (!want.length) return out;
  const people = await activePeopleByIds(want); // уволенные/удалённые отбрасываются
  const already = new Set((await prisma.canvasCommentMention.findMany({ where: { commentId }, select: { userId: true } })).map((m) => m.userId));
  const row = await getCanvasFile(fileId);
  const roles = new Map<string, CanvasRole | null>();
  for (const uid of people.keys()) {
    if (already.has(uid)) continue;
    const target = await sessionUserById(uid);
    roles.set(uid, target ? (await canvasRoleForRow(target, row)).role : null);
  }
  const split = splitMentions(want, user.id, new Set(people.keys()), already, (id) => roles.get(id) ?? null);
  for (const uid of [...split.notify, ...split.noAccess]) await prisma.canvasCommentMention.create({ data: { commentId, userId: uid } });
  for (const uid of split.noAccess) out.noAccess.push(people.get(uid)!);
  for (const uid of split.notify) {
    await notifyInAppAndPush({
      userId: uid,
      title: `Вас упомянули в холсте «${row.title}»`,
      body: `${fullName(user)}: ${body.slice(0, 140)}`,
      link: `/canvas/${fileId}?comment=${threadId}`,
    });
    await prisma.canvasCommentMention.update({ where: { commentId_userId: { commentId, userId: uid } }, data: { notifiedAt: new Date() } });
    out.notified.push(uid);
  }
  return out;
}

export type AddCommentInput = {
  body: string;
  nodeId?: string | null;
  threadId?: string | null;
  parentId?: string | null;
  x?: number;
  y?: number;
  anchor?: "point" | "node";
  dx?: number | null;
  dy?: number | null;
  pageId?: string | null;
  mentions?: string[];
};

export async function addComment(user: SessionUser, fileId: string, input: AddCommentInput, ip: string) {
  await requireCanvasRole(user, fileId, "commenter", { ip });
  const body = input.body.trim().slice(0, 4000);
  if (!body) throw new CanvasError(400, "Пустой комментарий");
  let nodeId = input.nodeId ?? null;
  let threadId = input.threadId ?? null;
  let pageId = input.pageId ?? null;
  let parentId: string | null = null;
  if (threadId) {
    const root = await prisma.canvasComment.findFirst({ where: { id: threadId, fileId, deletedAt: null } });
    if (!root || root.threadId !== root.id) throw new CanvasError(404, "Ветка комментариев не найдена");
    nodeId = root.nodeId;
    pageId = root.pageId;
    parentId = input.parentId && (await prisma.canvasComment.findFirst({ where: { id: input.parentId, fileId, threadId, deletedAt: null } })) ? input.parentId : root.id;
  }
  const anchor = !threadId && input.anchor === "node" && nodeId ? "node" : "point";
  const created = await prisma.canvasComment.create({
    data: {
      fileId,
      threadId: threadId ?? "",
      parentId,
      nodeId,
      anchor,
      dx: anchor === "node" ? (input.dx ?? 0) : null,
      dy: anchor === "node" ? (input.dy ?? 0) : null,
      pageId,
      x: input.x ?? 0,
      y: input.y ?? 0,
      body,
      authorId: user.id,
    },
  });
  if (!threadId) await prisma.canvasComment.update({ where: { id: created.id }, data: { threadId: created.id } });
  await audit({ userId: user.id, action: "canvas.comment", entity: "canvas", entityId: fileId, details: created.id, ip });
  const mentions = await processMentions(user, fileId, created.id, threadId ?? created.id, body, input.mentions ?? []);
  commentsChanged(fileId);
  return { id: created.id, threadId: threadId ?? created.id, mentions };
}

export async function updateComment(
  user: SessionUser,
  fileId: string,
  commentId: string,
  input: { resolved?: boolean; body?: string; delete?: boolean; mentions?: string[] },
  ip = "",
): Promise<{ mentions: MentionResult | null; role: CanvasRole }> {
  const { role } = await requireCanvasRole(user, fileId, "commenter", { ip });
  const c = await prisma.canvasComment.findFirst({ where: { id: commentId, fileId, deletedAt: null } });
  if (!c) throw new CanvasError(404, "Комментарий не найден");
  const own = c.authorId === user.id;
  if ((input.body !== undefined || input.delete) && !own) {
    throw new CanvasError(403, "Править и удалять можно только свой комментарий");
  }
  if (input.resolved !== undefined) {
    // PLAN §9.2: «Решено»/«Открыть снова» — автор ветки, editor или owner (commenter — только в своей ветке).
    const root = c.threadId === c.id ? c : await prisma.canvasComment.findFirst({ where: { id: c.threadId, fileId }, select: { authorId: true } });
    if (!canResolveThread(role, root?.authorId ?? null, user.id)) throw new CanvasError(403, "Решить ветку может её автор, редактор или владелец");
    // Решить/открыть — для всей ветки.
    await prisma.canvasComment.updateMany({
      where: { fileId, threadId: c.threadId },
      data: input.resolved ? { resolvedAt: new Date(), resolvedById: user.id } : { resolvedAt: null, resolvedById: null },
    });
    await audit({ userId: user.id, action: "canvas.comment", entity: "canvas", entityId: fileId, details: `${input.resolved ? "resolve" : "reopen"} ${c.threadId}`, ip });
  }
  let mentions: MentionResult | null = null;
  if (input.body !== undefined) {
    const body = input.body.trim().slice(0, 4000);
    if (!body) throw new CanvasError(400, "Пустой комментарий");
    if (body !== c.body) {
      await prisma.canvasComment.update({ where: { id: commentId }, data: { body, editedAt: new Date() } });
      await audit({ userId: user.id, action: "canvas.comment", entity: "canvas", entityId: fileId, details: `edit ${commentId}`, ip });
    }
    if (input.mentions?.length) mentions = await processMentions(user, fileId, commentId, c.threadId, body, input.mentions);
  }
  if (input.delete) {
    await prisma.canvasComment.update({ where: { id: commentId }, data: { deletedAt: new Date() } });
    await audit({ userId: user.id, action: "canvas.comment", entity: "canvas", entityId: fileId, details: `delete ${commentId}`, ip });
  }
  commentsChanged(fileId);
  return { mentions, role };
}

// QA BUG-21-04: тип вложения — только по содержимому. Общий sniffMime для .jpg/.png/.webp без сигнатуры доверяет
// заявленному MIME (так «fake.png» с HTML становился image/png), а 3D-форматы принимает по расширению. Для комментариев
// (фото, PDF, офис) требуем сигнатуру итогового типа; всё остальное → 415.
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP = (b: Buffer) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const COMMENT_SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/jpeg": (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/webp": (b) => b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  "application/pdf": (b) => b.subarray(0, 1024).toString("latin1").trimStart().startsWith("%PDF-"),
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ZIP,
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ZIP,
  "application/msword": (b) => b.subarray(0, 8).equals(OLE),
  "application/vnd.ms-excel": (b) => b.subarray(0, 8).equals(OLE),
};

/** MIME вложения комментария по магическим байтам или null (→ 415). Экспорт для юнит-теста. */
export function commentAttachmentMime(buffer: Buffer, declared: string, name: string): string | null {
  const mime = sniffMime(buffer, declared, name);
  if (!mime) return null;
  const sig = COMMENT_SIGNATURES[mime];
  return sig && sig(buffer) ? mime : null;
}

/** Вложение к своему комментарию (commenter+, только автор). Типы — общий allowlist files.ts (фото, PDF, офис). */
export async function addCommentAttachment(
  user: SessionUser,
  fileId: string,
  commentId: string,
  file: { buffer: Buffer; name: string; type: string },
  ip: string,
) {
  await requireCanvasRole(user, fileId, "commenter", { ip });
  const c = await prisma.canvasComment.findFirst({ where: { id: commentId, fileId, deletedAt: null }, select: { authorId: true } });
  if (!c) throw new CanvasError(404, "Комментарий не найден");
  if (c.authorId !== user.id) throw new CanvasError(403, "Вложения добавляет только автор комментария");
  if ((await prisma.canvasCommentAttachment.count({ where: { commentId } })) >= MAX_ATTACH) throw new CanvasError(400, `Не больше ${MAX_ATTACH} вложений`);
  if (file.buffer.length > COMMENT_ATTACH_MAX_BYTES) throw new CanvasError(413, `Файл больше ${formatMb(COMMENT_ATTACH_MAX_BYTES)}`);
  if (!commentAttachmentMime(file.buffer, file.type || "", file.name || "file")) {
    throw new CanvasError(415, "Этот тип файла нельзя загрузить: содержимое не совпадает с типом (фото, PDF, Word, Excel)");
  }
  let stored;
  try {
    stored = await saveUpload({ buffer: file.buffer, originalName: file.name || "file", declaredMime: file.type || "", userId: user.id, maxBytes: COMMENT_ATTACH_MAX_BYTES });
  } catch (error) {
    throw new CanvasError(415, (error as Error).message || "Этот тип файла нельзя загрузить");
  }
  const att = await prisma.canvasCommentAttachment.create({
    data: { commentId, storedFileId: stored.id, name: stored.originalName, mime: stored.mimeType, size: stored.size },
  });
  await audit({ userId: user.id, action: "canvas.comment", entity: "canvas", entityId: fileId, details: `attach ${commentId} ${att.id}`, ip });
  commentsChanged(fileId);
  return { id: att.id, name: att.name, mime: att.mime, size: asSize(att.size) };
}

/** То же для файла, собранного из кусков (до 5 ГБ): проверка подписи по первым 64 КБ, файл переносится rename-ом. */
export async function addCommentAttachmentFromPath(user: SessionUser, fileId: string, commentId: string, u: AssembledUpload, ip: string) {
  await requireCanvasRole(user, fileId, "commenter", { ip });
  const c = await prisma.canvasComment.findFirst({ where: { id: commentId, fileId, deletedAt: null }, select: { authorId: true } });
  if (!c) throw new CanvasError(404, "Комментарий не найден");
  if (c.authorId !== user.id) throw new CanvasError(403, "Вложения добавляет только автор комментария");
  if ((await prisma.canvasCommentAttachment.count({ where: { commentId } })) >= MAX_ATTACH) throw new CanvasError(400, `Не больше ${MAX_ATTACH} вложений`);
  if (u.size > COMMENT_ATTACH_MAX_BYTES) throw new CanvasError(413, `Файл больше ${formatMb(COMMENT_ATTACH_MAX_BYTES)}`);
  const mime = commentAttachmentMime(await readFileHead(u.path), u.type || "", u.name || "file");
  if (!mime) throw new CanvasError(415, "Этот тип файла нельзя загрузить: содержимое не совпадает с типом (фото, PDF, Word, Excel)");
  const stored = await adoptCanvasUpload(u, { originalName: u.name || "file", userId: user.id, mime });
  const att = await prisma.canvasCommentAttachment.create({
    data: { commentId, storedFileId: stored.id, name: stored.originalName, mime: stored.mimeType, size: dbSize(u.size) },
  });
  await audit({ userId: user.id, action: "canvas.comment", entity: "canvas", entityId: fileId, details: `attach ${commentId} ${att.id}`, ip });
  commentsChanged(fileId);
  return { id: att.id, name: att.name, mime: att.mime, size: asSize(att.size) };
}

/** Для отдачи потоком: путь и размер без чтения файла в память. */
export async function openCommentAttachment(user: SessionUser, fileId: string, attachmentId: string, ip: string) {
  await requireCanvasRole(user, fileId, "viewer", { ip });
  const att = await prisma.canvasCommentAttachment.findFirst({ where: { id: attachmentId, comment: { fileId, deletedAt: null } } });
  if (!att) throw new CanvasError(404, "Вложение не найдено");
  const rec = await prisma.storedFile.findUnique({ where: { id: att.storedFileId } });
  if (!rec || rec.path.includes("..") || path.isAbsolute(rec.path)) throw new CanvasError(404, "Вложение не найдено");
  const abs = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), rec.path));
  const st = await stat(/* turbopackIgnore: true */ abs).catch(() => null);
  if (!st) throw new CanvasError(404, "Вложение не найдено");
  return { abs, size: st.size, name: att.name, mime: att.mime };
}

export async function readCommentAttachment(user: SessionUser, fileId: string, attachmentId: string, ip: string) {
  await requireCanvasRole(user, fileId, "viewer", { ip });
  const att = await prisma.canvasCommentAttachment.findFirst({ where: { id: attachmentId, comment: { fileId, deletedAt: null } } });
  if (!att) throw new CanvasError(404, "Вложение не найдено");
  const f = await readStoredFile(att.storedFileId);
  if (!f) throw new CanvasError(404, "Вложение не найдено");
  return { buffer: f.buffer, name: att.name, mime: att.mime };
}

export function canComment(role: CanvasRole | null) {
  return roleAtLeast(role, "commenter");
}
