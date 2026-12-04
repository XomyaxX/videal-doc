import { mkdir, readFile, rename, writeFile, copyFile, stat } from "fs/promises";
import { hasBetaAccess } from "./beta-access";
import path from "path";
import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { audit, auditRequestIp } from "./audit";
import { getSession } from "./auth";
import { assertInside, fileRoot } from "./files";
import { fullName } from "./names";
import { prisma } from "./prisma";
import { asSize } from "./file-size";
import { userCan, type SessionUser } from "./types";
import * as Y from "yjs";
import { initDesignDoc } from "./canvas-ydoc";
import { revokeCanvasAccessSoon } from "./canvas-revoke";
import { DEPARTMENT_SHARE_DENIED, departmentShareAllowed, resolveCanvasRole, roleAtLeast, ROLE_LABEL, type CanvasRole } from "./canvas-access";
import {
  CanvasDocError,
  MAX_DOC_BYTES,
  emptyDoc,
  liveElementCount,
  needsExplicitClear,
  parseDoc,
  sanitizeDoc,
  type CanvasDoc,
} from "./canvas-doc";

/**
 * Раздел «Холст» (PLAN.md), этап 1 — «Мудборд». Флаг CANVAS=1, права canvas.view / canvas.edit / canvas.manage
 * (в пресете только у superadmin). Серверная логика сохранения — здесь, роуты тонкие:
 * сейчас PUT полной сцены + version/409, позже сюда же — patch и WebSocket (этап 5).
 */

export type CanvasAccess = { view: boolean; edit: boolean; manage: boolean };

export function canvasFlagOn() {
  return process.env.CANVAS === "1";
}

/** 51: решение владельца 12.11 — Холст только суперадмину. CANVAS_SUPERADMIN_ONLY=0 снимает ограничение (тогда — права canvas.*). */
export function canvasSuperadminOnly() {
  return process.env.CANVAS_SUPERADMIN_ONLY !== "0";
}

export async function canvasAccess(user: SessionUser): Promise<CanvasAccess> {
  if (!canvasFlagOn()) return { view: false, edit: false, manage: false };
  if (canvasSuperadminOnly() && user.roleCode !== "superadmin") {
    // Точечный доступ: БД (UserBetaAccess) или запасной CANVAS_ALLOW_USER_IDS; без canvas.manage.
    if (await hasBetaAccess(user, "canvas")) {
      const readOnly = Boolean((user as { suspension?: { readOnly?: boolean } | null }).suspension?.readOnly);
      return { view: true, edit: !readOnly, manage: false };
    }
    return { view: false, edit: false, manage: false };
  }
  const manage = userCan(user, "canvas.manage");
  const edit = manage || userCan(user, "canvas.edit");
  const view = edit || userCan(user, "canvas.view");
  return { view, edit, manage };
}

export class CanvasError extends Error {
  status: number;
  payload?: Record<string, unknown>;
  constructor(status: number, message: string, payload?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

type GuardOk = { ok: true; user: SessionUser; access: CanvasAccess; ip: string };
type GuardFail = { ok: false; res: NextResponse };

export async function canvasApiGuard(req: NextRequest, need: keyof CanvasAccess = "view"): Promise<GuardOk | GuardFail> {
  if (!canvasFlagOn()) return { ok: false, res: NextResponse.json({ error: "Раздел выключен" }, { status: 404 }) };
  const session = await getSession();
  if (!session) return { ok: false, res: NextResponse.json({ error: "Нужно войти" }, { status: 401 }) };
  const access = await canvasAccess(session.user);
  if (!access[need]) {
    const text = need === "view" ? "Нет доступа" : need === "edit" ? "Только просмотр" : "Нужно право canvas.manage";
    return { ok: false, res: NextResponse.json({ error: text }, { status: 403 }) };
  }
  return { ok: true, user: session.user, access, ip: auditRequestIp(req) };
}

export function canvasErrorResponse(error: unknown) {
  if (error instanceof CanvasError) {
    return NextResponse.json({ error: error.message, ...(error.payload ?? {}) }, { status: error.status });
  }
  if (error instanceof CanvasDocError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error(error);
  return NextResponse.json({ error: "Не получилось сохранить" }, { status: 500 });
}

// ---------- диск: FILE_ROOT/canvas/<id>/doc.json ----------

export function canvasRoot() {
  return path.join(/* turbopackIgnore: true */ fileRoot(), "canvas");
}

function relDocPath(id: string) {
  return `canvas/${id}/doc.json`;
}

/** engine=yjs (этап 2): FILE_ROOT/canvas/<id>/doc.bin = Y.encodeStateAsUpdate. */
export function relBinPath(id: string) {
  return `canvas/${id}/doc.bin`;
}

export function absFromRel(rel: string) {
  if (rel.includes("..") || path.isAbsolute(rel)) throw new Error("Некорректный путь");
  return assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), rel));
}

export async function writeAtomic(abs: string, data: string | Uint8Array) {
  await mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  if (typeof data === "string") await writeFile(/* turbopackIgnore: true */ tmp, data, "utf8");
  else await writeFile(/* turbopackIgnore: true */ tmp, data);
  await rename(/* turbopackIgnore: true */ tmp, abs);
}

export async function readDocFile(rel: string): Promise<CanvasDoc> {
  if (!rel) return emptyDoc();
  if (rel.endsWith(".bin")) throw new CanvasError(409, "Это дизайн-файл (engine=yjs), а не мудборд");
  try {
    return parseDoc(await readFile(/* turbopackIgnore: true */ absFromRel(rel), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyDoc();
    throw error;
  }
}

// Один процесс Next: последовательная запись по каждому холсту (проверка версии → файл → БД без гонок).
const locks = new Map<string, Promise<unknown>>();
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => null).then(fn);
  locks.set(key, next);
  // .catch: ошибка fn уходит вызывающему через return next; производный от finally промис не должен давать unhandledRejection.
  next.finally(() => {
    if (locks.get(key) === next) locks.delete(key);
  }).catch(() => undefined);
  return next;
}

// ---------- DTO ----------

const fileInclude = {
  owner: { select: { id: true, lastName: true, firstName: true, middleName: true } },
  updatedBy: { select: { lastName: true, firstName: true, middleName: true } },
  responsible: { select: { id: true, lastName: true, firstName: true, middleName: true } },
  department: { select: { id: true, name: true } },
  workBoardTask: { select: { id: true, title: true } },
} satisfies Prisma.CanvasFileInclude;

type FileRow = Prisma.CanvasFileGetPayload<{ include: typeof fileInclude }>;

export type CanvasFileDto = {
  id: string;
  title: string;
  kind: string;
  engine: string;
  ownerId: string | null;
  ownerName: string;
  updatedByName: string;
  departmentId: string | null;
  departmentName: string;
  workBoardTaskId: string | null;
  workBoardTaskTitle: string;
  version: number;
  elementCount: number;
  docSize: number;
  hasThumb: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** 2.1-a (SCHEMA v1.3 §3.6) */
  visibility: string;
  departmentRole: string;
  linkAccess: string;
  responsibleId: string | null;
  responsibleName: string;
  /** Роль смотрящего (если DTO строился для пользователя) и избранное. */
  myRole: CanvasRole | null;
  favorite: boolean;
};

function toDto(row: FileRow, extra: { myRole?: CanvasRole | null; favorite?: boolean } = {}): CanvasFileDto {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    engine: row.engine,
    ownerId: row.ownerId,
    ownerName: row.owner ? fullName(row.owner) : "",
    updatedByName: row.updatedBy ? fullName(row.updatedBy) : "",
    departmentId: row.departmentId,
    departmentName: row.department?.name ?? "",
    workBoardTaskId: row.workBoardTaskId,
    workBoardTaskTitle: row.workBoardTask?.title ?? "",
    version: row.version,
    elementCount: row.elementCount,
    docSize: asSize(row.docSize),
    hasThumb: Boolean(row.thumbFileId),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    visibility: row.visibility,
    departmentRole: row.departmentRole,
    linkAccess: row.linkAccess,
    responsibleId: row.responsibleId,
    responsibleName: row.responsible ? fullName(row.responsible) : "",
    myRole: extra.myRole ?? null,
    favorite: Boolean(extra.favorite),
  };
}

// ---------- права на файл (SCHEMA v1.3 §3.6, правила — canvas-access.ts) ----------

async function accessUser(user: SessionUser) {
  const a = await canvasAccess(user);
  return { id: user.id, departmentId: user.departmentId, flag: canvasFlagOn(), view: a.view, edit: a.edit, manage: a.manage };
}

type RoleRow = { id: string; ownerId: string | null; visibility: string; departmentId: string | null; departmentRole: string; linkAccess: string };

export async function canvasRoleForRow(user: SessionUser, row: RoleRow) {
  const member = await prisma.canvasMember.findUnique({ where: { fileId_userId: { fileId: row.id, userId: user.id } }, select: { role: true } });
  return resolveCanvasRole(await accessUser(user), row, member?.role ?? null);
}

// canvas.manage открывает чужой приватный файл → AuditLog canvas.admin.open. Страница пишет всегда; API — не чаще раза
// в минуту на пару (пользователь, файл), чтобы doc/thumb/assets сразу после открытия не дублировали запись.
const adminOpenSeen = new Map<string, number>();
export async function auditAdminOpen(user: SessionUser, fileId: string, ip: string, force = false) {
  const key = `${user.id}:${fileId}`;
  const now = Date.now();
  if (!force && now - (adminOpenSeen.get(key) ?? 0) < 60_000) return;
  adminOpenSeen.set(key, now);
  if (adminOpenSeen.size > 5000) adminOpenSeen.clear();
  await audit({ userId: user.id, action: "canvas.admin.open", entity: "canvas", entityId: fileId, details: "canvas.manage", ip }).catch(() => undefined);
}

const NEED_TEXT: Record<CanvasRole, string> = {
  viewer: "Нет доступа",
  commenter: "Только просмотр: комментировать могут комментаторы и редакторы",
  editor: "Только просмотр или комментарии: править могут редакторы",
  owner: "Это может только владелец холста",
};

/**
 * Файл + роль с проверкой «не ниже need». Нет роли → 404 (существование не раскрываем), роль ниже → 403.
 * Аудит canvas.admin.open, если доступ дал только canvas.manage.
 */
export async function requireCanvasRole(
  user: SessionUser,
  id: string,
  need: CanvasRole,
  opts: { allowDeleted?: boolean; ip?: string; forceAudit?: boolean } = {},
) {
  const row = await getCanvasFile(id, { allowDeleted: opts.allowDeleted });
  const r = await canvasRoleForRow(user, row);
  if (!r.role) throw new CanvasError(404, "Холст не найден");
  if (!roleAtLeast(r.role, need)) throw new CanvasError(403, NEED_TEXT[need], { role: r.role });
  if (r.via === "manage" && !r.roleWithoutManage) await auditAdminOpen(user, id, opts.ip || "", opts.forceAudit);
  return { row, role: r.role, via: r.via };
}

type FileGuardOk = GuardOk & { role: CanvasRole; row: FileRow };

/** canvasApiGuard (401/403 по правам раздела) + роль на файл (404/403). Используется всеми /api/canvas/:id/*. */
export async function canvasFileGuard(
  req: NextRequest,
  id: string,
  need: CanvasRole,
  opts: { allowDeleted?: boolean } = {},
): Promise<FileGuardOk | GuardFail> {
  const guard = await canvasApiGuard(req, "view");
  if (!guard.ok) return guard;
  try {
    const { row, role } = await requireCanvasRole(guard.user, id, need, { ...opts, ip: guard.ip });
    return { ...guard, role, row };
  } catch (error) {
    return { ok: false, res: canvasErrorResponse(error) };
  }
}

export { ROLE_LABEL };

// ---------- файлы холстов ----------

export type CanvasListScope = "all" | "mine" | "shared" | "department";

/**
 * Список и поиск — только доступные файлы (правила 1–6 SCHEMA v1.3 §3.6; ссылка в список не добавляет).
 * scope: mine — я владелец; shared — я участник, но не владелец; department — открыт моему отделу; all — всё доступное.
 */
export async function listCanvasFiles(
  user: SessionUser,
  opts: { trash?: boolean; kind?: string; scope?: CanvasListScope; responsibleId?: string | null; favorite?: boolean; q?: string },
) {
  const au = await accessUser(user);
  if (!au.flag || !au.view) return [];
  const visible: Prisma.CanvasFileWhereInput[] = [
    { ownerId: user.id },
    { members: { some: { userId: user.id } } },
    { visibility: "crm" },
    ...(user.departmentId ? [{ visibility: "department", departmentId: user.departmentId }] : []),
  ];
  const scopeWhere: Prisma.CanvasFileWhereInput =
    opts.scope === "mine"
      ? { ownerId: user.id }
      : opts.scope === "shared"
        ? { members: { some: { userId: user.id } }, NOT: { ownerId: user.id } }
        : opts.scope === "department"
          ? { visibility: "department", departmentId: user.departmentId ?? "__none__" }
          : {};
  const q = (opts.q || "").trim().slice(0, 100);
  const rows = await prisma.canvasFile.findMany({
    where: {
      AND: [
        { deletedAt: opts.trash ? { not: null } : null },
        opts.kind ? { kind: opts.kind } : {},
        au.manage ? {} : { OR: visible },
        scopeWhere,
        opts.responsibleId ? { responsibleId: opts.responsibleId } : {},
        opts.favorite ? { favorites: { some: { userId: user.id } } } : {},
        q ? { title: { contains: q } } : {},
      ],
    },
    include: { ...fileInclude, members: { where: { userId: user.id }, select: { role: true } }, favorites: { where: { userId: user.id }, select: { userId: true } } },
    orderBy: { updatedAt: "desc" },
  });
  const out: CanvasFileDto[] = [];
  for (const row of rows) {
    const r = resolveCanvasRole(au, row, row.members[0]?.role ?? null, { viaLink: false });
    if (!r.role) continue; // защита в глубину: where и правила должны совпадать
    out.push(toDto(row, { myRole: r.role, favorite: row.favorites.length > 0 }));
  }
  return out;
}

/** DTO одного файла для смотрящего (страница, «Поделиться»). */
export async function canvasFileDtoFor(user: SessionUser, id: string, role: CanvasRole) {
  const row = await getCanvasFile(id);
  const fav = await prisma.canvasFavorite.findUnique({ where: { userId_fileId: { userId: user.id, fileId: id } } });
  return toDto(row, { myRole: role, favorite: Boolean(fav) });
}

export async function getCanvasFile(id: string, opts: { allowDeleted?: boolean } = {}) {
  const row = await prisma.canvasFile.findUnique({ where: { id }, include: fileInclude });
  if (!row || (row.deletedAt && !opts.allowDeleted)) throw new CanvasError(404, "Холст не найден");
  return row;
}

async function checkLinks(data: { departmentId?: string | null; workBoardTaskId?: string | null }) {
  if (data.departmentId) {
    const dep = await prisma.department.findFirst({ where: { id: data.departmentId, deletedAt: null }, select: { id: true } });
    if (!dep) throw new CanvasError(400, "Отдел не найден");
  }
  if (data.workBoardTaskId) {
    const task = await prisma.workBoardTask.findFirst({ where: { id: data.workBoardTaskId, deletedAt: null }, select: { id: true } });
    if (!task) throw new CanvasError(400, "Карточка доски задач не найдена");
  }
}

export async function createCanvasFile(
  user: SessionUser,
  input: {
    title: string;
    kind?: string;
    departmentId?: string | null;
    workBoardTaskId?: string | null;
    /** 2.1-a: «Только я» (private, по умолчанию) или «Отдел» (department, роль viewer|commenter) */
    visibility?: "private" | "department";
    departmentRole?: "viewer" | "commenter";
    /** Волна 5, п.52: из какого шаблона (только для журнала; снимок приходит в seedDoc). */
    templateId?: string | null;
  },
  ip: string,
  seedDoc?: CanvasDoc | Uint8Array,
) {
  await checkLinks(input);
  const kind = input.kind === "design" ? "design" : "board";
  const toDept = input.visibility === "department";
  const deptId = toDept ? input.departmentId || user.departmentId : input.departmentId || null;
  if (toDept && !deptId) throw new CanvasError(400, "У вас не указан отдел — холст можно создать только приватным");
  if (toDept && input.departmentId && input.departmentId !== user.departmentId && !(await canvasAccess(user)).manage) {
    throw new CanvasError(403, "Открыть холст можно только своему отделу");
  }
  // SCHEMA v1.3 §3.6: новый файл приватный; владелец — ownerId, строка CanvasMember для владельца не создаётся.
  const row = await prisma.canvasFile.create({
    data: {
      title: input.title.trim().slice(0, 200) || "Без названия",
      kind,
      engine: kind === "design" ? "yjs" : "excalidraw",
      ownerId: user.id,
      updatedById: user.id,
      departmentId: deptId,
      workBoardTaskId: input.workBoardTaskId || null,
      visibility: toDept ? "department" : "private",
      departmentRole: input.departmentRole === "commenter" ? "commenter" : "viewer",
    },
  });
  if (kind === "design") {
    // Дизайн-файл: Y.Doc (meta + первая страница) или переданный снимок (дубль/пример).
    const ydoc = new Y.Doc();
    if (seedDoc instanceof Uint8Array) Y.applyUpdate(ydoc, seedDoc);
    else initDesignDoc(ydoc);
    const bytes = Y.encodeStateAsUpdate(ydoc);
    let count = 0;
    ydoc.getMap<Y.Map<unknown>>("nodes").forEach((m) => {
      if (m instanceof Y.Map && m.get("type") !== "page") count++;
    });
    const relBin = relBinPath(row.id);
    await writeAtomic(absFromRel(relBin), bytes);
    await prisma.canvasFile.update({ where: { id: row.id }, data: { docPath: relBin, docSize: bytes.length, elementCount: count } });
    await audit({ userId: user.id, action: "canvas.create", entity: "canvas", entityId: row.id, details: `${row.title} [design] ${row.visibility}${input.templateId ? ` template:${input.templateId}` : ""}`, ip });
    return toDto(await getCanvasFile(row.id), { myRole: "owner" });
  }
  const doc = seedDoc instanceof Uint8Array ? emptyDoc() : (seedDoc ?? emptyDoc());
  const rel = relDocPath(row.id);
  const text = JSON.stringify(doc);
  await writeAtomic(absFromRel(rel), text);
  await prisma.canvasFile.update({
    where: { id: row.id },
    data: { docPath: rel, docSize: Buffer.byteLength(text), elementCount: liveElementCount(doc) },
  });
  await audit({ userId: user.id, action: "canvas.create", entity: "canvas", entityId: row.id, details: `${row.title} ${row.visibility}${input.templateId ? ` template:${input.templateId}` : ""}`, ip });
  return toDto(await getCanvasFile(row.id), { myRole: "owner" });
}

export async function updateCanvasMeta(
  user: SessionUser,
  access: CanvasAccess,
  id: string,
  input: { title?: string; departmentId?: string | null; workBoardTaskId?: string | null; restore?: boolean; responsibleId?: string | null },
  ip: string,
) {
  // Права: правка полей — editor; восстановление из корзины — владелец/canvas.manage; отдел у холста «для отдела»
  // меняет доступ → только владелец (+ revoke).
  const { row, role } = await requireCanvasRole(user, id, input.restore ? "owner" : "editor", { allowDeleted: Boolean(input.restore), ip });
  void access;
  const deptChanges = input.departmentId !== undefined && input.departmentId !== row.departmentId;
  if (deptChanges && row.visibility === "department" && role !== "owner") {
    throw new CanvasError(403, "Отдел холста, открытого отделу, меняет только владелец");
  }
  // QA BUG-21-02: перенос холста «для отдела» в чужой отдел = открыть чужому отделу — как при создании, только свой.
  if (
    deptChanges &&
    !departmentShareAllowed(
      { departmentId: user.departmentId, manage: (await canvasAccess(user)).manage },
      row,
      { visibility: row.visibility, departmentId: input.departmentId ?? null },
    )
  ) {
    throw new CanvasError(403, DEPARTMENT_SHARE_DENIED);
  }
  if (input.responsibleId) {
    const u = await prisma.user.findFirst({ where: { id: input.responsibleId, deletedAt: null, status: { not: "dismissed" } }, select: { id: true } });
    if (!u) throw new CanvasError(400, "Ответственный не найден среди работающих сотрудников");
  }
  await checkLinks(input);
  await prisma.canvasFile.update({
    where: { id },
    data: {
      ...(input.title !== undefined ? { title: input.title.trim().slice(0, 200) || "Без названия" } : {}),
      ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
      ...(input.workBoardTaskId !== undefined ? { workBoardTaskId: input.workBoardTaskId } : {}),
      ...(input.responsibleId !== undefined ? { responsibleId: input.responsibleId } : {}),
      ...(input.restore ? { deletedAt: null } : {}),
    },
  });
  if (deptChanges && row.visibility === "department") revokeCanvasAccessSoon({ fileId: id });
  await audit({
    userId: user.id,
    action: input.restore ? "canvas.restore" : "canvas.update",
    entity: "canvas",
    entityId: id,
    details: JSON.stringify(input).slice(0, 500),
    ip,
  });
  return toDto(await getCanvasFile(id), { myRole: role });
}

/** «В корзину» — только мягко (deletedAt). Физически снимки и картинки не удаляются. */
export async function trashCanvasFile(user: SessionUser, access: CanvasAccess, id: string, ip: string) {
  void access;
  const { row } = await requireCanvasRole(user, id, "owner", { ip }); // владелец или canvas.manage
  await prisma.canvasFile.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit({ userId: user.id, action: "canvas.trash", entity: "canvas", entityId: id, details: row.title, ip });
  if (row.engine === "yjs") revokeCanvasAccessSoon({ fileId: id }); // в корзине → ws-auth 404 → закрыть соединения
}

export async function duplicateCanvasFile(user: SessionUser, id: string, ip: string) {
  const src = await getCanvasFile(id);
  const doc = src.engine === "yjs" ? await readBinFile(src.docPath) : await readDocFile(src.docPath);
  const copy = await createCanvasFile(
    user,
    { title: `${src.title} (копия)`.slice(0, 200), kind: src.kind, departmentId: src.departmentId, workBoardTaskId: src.workBoardTaskId },
    ip,
    doc,
  );
  // Картинки не копируем байтами: новые CanvasAsset ссылаются на те же StoredFile.
  const assets = await prisma.canvasAsset.findMany({ where: { fileId: id } });
  for (const a of assets) {
    await prisma.canvasAsset.create({
      data: {
        fileId: copy.id,
        assetKey: a.assetKey,
        storedFileId: a.storedFileId,
        previewStoredFileId: a.previewStoredFileId,
        sha256: a.sha256,
        mime: a.mime,
        width: a.width,
        height: a.height,
        createdById: user.id,
      },
    });
  }
  return copy;
}

// ---------- документ ----------

/** Снимок Yjs с диска; нет файла → пустой документ (валидный пустой update). */
export async function readBinFile(rel: string): Promise<Uint8Array> {
  if (!rel) return Y.encodeStateAsUpdate(new Y.Doc());
  try {
    return new Uint8Array(await readFile(/* turbopackIgnore: true */ absFromRel(rel)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return Y.encodeStateAsUpdate(new Y.Doc());
    throw error;
  }
}

/** Метаданные дизайн-файла (engine=yjs) для страницы редактора; сам документ клиент берёт GET /doc (octet-stream). */
export async function loadDesignMeta(id: string) {
  const row = await getCanvasFile(id);
  if (row.engine !== "yjs") throw new CanvasError(409, "Это мудборд, а не дизайн-файл");
  const assets = await prisma.canvasAsset.findMany({
    where: { fileId: id },
    select: { id: true, assetKey: true, mime: true, kind: true, width: true, height: true },
  });
  return { file: toDto(row), version: row.version, assets };
}

export async function loadDoc(id: string) {
  const row = await getCanvasFile(id);
  if (row.engine === "yjs") throw new CanvasError(409, "Это дизайн-файл (engine=yjs)");
  const doc = await readDocFile(row.docPath);
  const assets = await prisma.canvasAsset.findMany({
    where: { fileId: id },
    select: { id: true, assetKey: true, mime: true, kind: true, width: true, height: true },
  });
  return { file: toDto(row), version: row.version, doc, assets };
}

export const SNAPSHOT_EVERY_MS = Math.max(1, Number(process.env.CANVAS_SNAPSHOT_MINUTES || 10)) * 60_000;

/**
 * Сохранение полной сцены. baseVersion ≠ текущей → 409 с актуальной сценой (клиент сливает и повторяет).
 * Автоснимок версии — не чаще раза в CANVAS_SNAPSHOT_MINUTES (по умолчанию 10 мин), без автоудаления старых.
 */
export async function saveDoc(
  user: SessionUser,
  id: string,
  baseVersion: number,
  input: unknown,
  opts: { clear?: boolean; ip?: string } = {},
) {
  const doc = sanitizeDoc(input);
  const text = JSON.stringify(doc);
  const size = Buffer.byteLength(text);
  if (size > MAX_DOC_BYTES) throw new CanvasError(413, "Документ больше 50 МБ");
  return withLock(id, async () => {
    const row = await getCanvasFile(id);
    if (row.version !== baseVersion) {
      const current = await readDocFile(row.docPath);
      throw new CanvasError(409, "Холст изменён в другой вкладке или другим сотрудником", {
        version: row.version,
        doc: current,
        updatedByName: row.updatedBy ? fullName(row.updatedBy) : "",
      });
    }
    const rel = row.docPath || relDocPath(id);
    // BUG-01: непустая сцена → пустая только с явным clear=1, и перед этим — автоснимок текущей сцены.
    let clearedSnapshot = false;
    if (liveElementCount(doc) === 0) {
      const current = await readDocFile(row.docPath);
      if (needsExplicitClear(current, doc)) {
        if (!opts.clear) {
          throw new CanvasError(422, "Сохранение пустой сцены поверх непустой отклонено (нужен clear=1)", {
            version: row.version,
            liveElements: liveElementCount(current),
          });
        }
        await writeSnapshot(user.id, id, row.version, rel, "Перед очисткой холста", "auto");
        await audit({ userId: user.id, action: "canvas.version", entity: "canvas", entityId: id, details: "pre-clear", ip: opts.ip || "" });
        clearedSnapshot = true;
      }
    }
    await writeAtomic(absFromRel(rel), text);
    const now = new Date();
    const takeSnapshot = !row.lastSnapshotAt || now.getTime() - row.lastSnapshotAt.getTime() >= SNAPSHOT_EVERY_MS;
    const nextVersion = row.version + 1;
    const res = await prisma.canvasFile.updateMany({
      where: { id, version: baseVersion },
      data: {
        version: nextVersion,
        docPath: rel,
        docSize: size,
        elementCount: liveElementCount(doc),
        updatedById: user.id,
        ...(takeSnapshot ? { lastSnapshotAt: now } : {}),
      },
    });
    if (res.count === 0) throw new CanvasError(409, "Холст изменён параллельно, повторите");
    if (takeSnapshot) await writeSnapshot(user.id, id, nextVersion, rel, "");
    return { version: nextVersion, docSize: size, snapshot: takeSnapshot || clearedSnapshot };
  });
}

export async function writeSnapshot(
  authorId: string,
  id: string,
  version: number,
  docRel: string,
  label: string,
  kind: "auto" | "named" | "pre-restore" = label ? "named" : "auto",
) {
  // Согласовано с этапом 5: FILE_ROOT/canvas/<fileId>/versions/<versionId>.json (для Yjs позже — .bin).
  const row = await prisma.canvasVersion.create({ data: { fileId: id, version, label, kind, docPath: "", authorId } });
  const rel = `canvas/${id}/versions/${row.id}${docRel.endsWith(".bin") ? ".bin" : ".json"}`;
  const abs = absFromRel(rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await copyFile(/* turbopackIgnore: true */ absFromRel(docRel), abs);
  const st = await stat(/* turbopackIgnore: true */ abs);
  return prisma.canvasVersion.update({ where: { id: row.id }, data: { docPath: rel, docSize: st.size } });
}

export async function createNamedVersion(user: SessionUser, id: string, label: string, ip: string) {
  return withLock(id, async () => {
    const row = await getCanvasFile(id);
    const v = await writeSnapshot(user.id, id, row.version, row.docPath || relDocPath(id), label.trim().slice(0, 120) || "Версия", "named");
    await audit({ userId: user.id, action: "canvas.version", entity: "canvas", entityId: id, details: v.label, ip });
    return v;
  });
}

export async function listVersions(id: string) {
  await getCanvasFile(id);
  const rows = await prisma.canvasVersion.findMany({
    where: { fileId: id },
    include: { author: { select: { lastName: true, firstName: true, middleName: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return rows.map((v) => ({
    id: v.id,
    version: v.version,
    label: v.label,
    kind: v.kind,
    docSize: asSize(v.docSize),
    authorName: v.author ? fullName(v.author) : "",
    createdAt: v.createdAt.toISOString(),
  }));
}

// ---------- комментарии: src/lib/canvas-comments.ts (2.1-a: ответы, @упоминания, вложения, права commenter) ----------

// ---------- ws-auth (для WebSocket-сайдкара этапа 5) ----------

export type { CanvasRole };
export type { CanvasCommentDto } from "./canvas-comments";

/**
 * Роль пользователя в холсте по SCHEMA v1.3 §3.6 (правила 1–8, максимум; см. canvas-access.ts). null — нет доступа
 * (страница/API → 404, ws-auth → 403). Файл не найден или в корзине → CanvasError 404.
 */
export async function canvasRoleFor(user: SessionUser, fileId: string): Promise<CanvasRole | null> {
  const row = await getCanvasFile(fileId);
  return (await canvasRoleForRow(user, row)).role;
}

/**
 * Запрос пришёл с loopback напрямую (не через nginx)? Next не отдаёт адрес сокета в route handler,
 * поэтому: Host = 127.0.0.1/localhost/[::1] и нет прокси-заголовков. Плюс в nginx — location deny (план выката).
 */
export function isLoopbackRequest(req: NextRequest) {
  const loop = (v: string) => /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+|localhost)$/i.test(v.trim());
  const hostLoop = (v: string) => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(v.trim());
  // Прокси-заголовки, которые ставит nginx/Cloudflare (Next сам их не добавляет).
  if (["x-real-ip", "cf-connecting-ip", "forwarded", "true-client-ip"].some((h) => req.headers.has(h))) return false;
  // x-forwarded-* Next выставляет сам (??=) из сокета/Host: все звенья должны быть loopback.
  const xff = req.headers.get("x-forwarded-for");
  if (xff && !xff.split(",").every(loop)) return false;
  const xfh = req.headers.get("x-forwarded-host");
  if (xfh && !hostLoop(xfh)) return false;
  return hostLoop(req.headers.get("host") || "");
}
