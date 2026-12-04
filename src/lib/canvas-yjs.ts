import { asSize } from "./file-size";
import * as Y from "yjs";
import { mkdir, open, readFile, rename, rm, stat } from "fs/promises";
import os from "os";
import path from "path";
import { audit } from "@/lib/audit";
import { CanvasError, canvasRoleFor, getCanvasFile } from "@/lib/canvas";
import { assertInside, fileRoot } from "@/lib/files";
import { prisma } from "@/lib/prisma";
import { sessionUserById } from "@/lib/auth";
import type { SessionUser } from "@/lib/types";

/**
 * «Холст», engine=yjs (этапы 2+, realtime этапа 5). CONTRACT-realtime.md v1.0, SCHEMA.md v1.0 §2.2.
 * Документ — FILE_ROOT/canvas/<id>/doc.bin (= Y.encodeStateAsUpdate). Пишут двое: CRM (PUT без открытой
 * WS-сессии) и сайдкар videal-canvas-ws. Оба — под межпроцессным локом doc.bin.lock (протокол ниже).
 * 409 для yjs не используется: Yjs-update сливается идемпотентно.
 */

export const YJS_DOC_MAX_BYTES = 50 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const VERSION_KINDS = ["auto", "named", "pre-restore"] as const;
export type CanvasVersionKind = (typeof VERSION_KINDS)[number];

export function sidecarUrl() {
  return (process.env.CANVAS_WS_INTERNAL_URL || "http://127.0.0.1:1235").replace(/\/+$/, "");
}

function assertId(id: string, what = "id") {
  if (!ID_RE.test(id)) throw new CanvasError(404, `Некорректный ${what}`);
}

export function relYjsDocPath(id: string) {
  assertId(id);
  return `canvas/${id}/doc.bin`;
}

function relVersionPath(fileId: string, versionId: string) {
  assertId(fileId);
  assertId(versionId, "versionId");
  return `canvas/${fileId}/versions/${versionId}.bin`;
}

function absFromRel(rel: string) {
  if (rel.includes("..") || path.isAbsolute(rel)) throw new Error("Некорректный путь");
  return assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), rel));
}

/** Атомарная запись байтов: tmp в той же папке → fsync → rename. */
export async function writeAtomicBytes(abs: string, data: Uint8Array) {
  await mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const fh = await open(/* turbopackIgnore: true */ tmp, "w", 0o640);
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    await rename(/* turbopackIgnore: true */ tmp, abs);
  } catch (e) {
    await rm(/* turbopackIgnore: true */ tmp, { force: true });
    throw e;
  }
}

// ---------- лок doc.bin (тот же протокол, что в сайдкаре: src/server/doc-lock.ts) ----------
// FILE_ROOT/canvas/<id>/doc.bin.lock, создаётся с флагом "wx" (O_EXCL), JSON {pid, host, owner, at};
// снимается unlink; старше 30 с — брошен и снимается. Внутри процесса — очередь промисов.
const inproc = new Map<string, Promise<unknown>>();
export async function withDocFileLock<T>(id: string, fn: () => Promise<T>, opts: { staleMs?: number; timeoutMs?: number } = {}): Promise<T> {
  const lockAbs = absFromRel(`canvas/${id}/doc.bin.lock`);
  const staleMs = opts.staleMs ?? 30_000;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const run = async () => {
    await mkdir(path.dirname(lockAbs), { recursive: true });
    const t0 = Date.now();
    for (;;) {
      try {
        const fh = await open(/* turbopackIgnore: true */ lockAbs, "wx", 0o640);
        try { await fh.writeFile(JSON.stringify({ pid: process.pid, host: os.hostname(), owner: "crm", at: new Date().toISOString() })); }
        finally { await fh.close(); }
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      const st = await stat(/* turbopackIgnore: true */ lockAbs).catch(() => null);
      if (st && Date.now() - st.mtimeMs > staleMs) { await rm(/* turbopackIgnore: true */ lockAbs, { force: true }); continue; }
      if (Date.now() - t0 > timeoutMs) throw new CanvasError(503, "Документ занят, повторите");
      await new Promise((r) => setTimeout(r, 15));
    }
    try { return await fn(); }
    finally { await rm(/* turbopackIgnore: true */ lockAbs, { force: true }); }
  };
  const prev = inproc.get(lockAbs) ?? Promise.resolve();
  const next = prev.catch(() => null).then(run);
  inproc.set(lockAbs, next);
  void next.finally(() => { if (inproc.get(lockAbs) === next) inproc.delete(lockAbs); }).catch(() => null);
  return next;
}

// ---------- документ ----------

export async function canvasEngine(id: string): Promise<string> {
  assertId(id);
  const row = await getCanvasFile(id);
  return row.engine || "excalidraw";
}

async function readDocBin(rel: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(/* turbopackIgnore: true */ absFromRel(rel)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Байт-массив — корректный Yjs update? (пустой — нет). */
export function isYjsUpdate(data: Uint8Array): boolean {
  if (!data.byteLength) return false;
  const d = new Y.Doc();
  try {
    Y.applyUpdate(d, data);
    return true;
  } catch {
    return false;
  } finally {
    d.destroy();
  }
}

export function elementCountOf(doc: Y.Doc): number {
  let n = 0;
  for (const v of doc.getMap<Y.Map<unknown>>("nodes").values()) if (v?.get?.("type") !== "page") n++;
  return n;
}

/** GET /api/canvas/:id/doc (engine=yjs): полное состояние + CanvasFile.version. */
export async function loadYjsDoc(id: string): Promise<{ version: number; data: Uint8Array }> {
  const row = await getCanvasFile(id);
  const bytes = await readDocBin(row.docPath && row.docPath.endsWith(".bin") ? row.docPath : relYjsDocPath(id));
  if (bytes && bytes.byteLength) return { version: row.version, data: bytes };
  return { version: row.version, data: Y.encodeStateAsUpdate(new Y.Doc()) }; // валидный пустой update
}

/** POST сайдкару /ws-internal/apply. "not-loaded" — документа в памяти сайдкара нет (или сайдкар не запущен). */
export async function sidecarApply(id: string, update: Uint8Array, userId: string | null): Promise<{ status: "applied"; docSize: number } | { status: "not-loaded" }> {
  const secret = process.env.CANVAS_WS_SECRET || "";
  if (!secret) return { status: "not-loaded" };
  let res: Response;
  try {
    res = await fetch(`${sidecarUrl()}/ws-internal/apply?fileId=${encodeURIComponent(id)}${userId ? `&userId=${encodeURIComponent(userId)}` : ""}`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "x-canvas-internal": secret },
      body: Buffer.from(update),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return { status: "not-loaded" }; // сайдкар остановлен → пишем на диск, он сольёт при открытии
  }
  if (res.status === 200) {
    const b = (await res.json().catch(() => ({}))) as { docSize?: number };
    return { status: "applied", docSize: Number(b.docSize ?? 0) };
  }
  if (res.status === 404) return { status: "not-loaded" };
  if (res.status === 400) throw new CanvasError(400, "Не Yjs update");
  throw new CanvasError(502, `Сайдкар ответил ${res.status}`);
}

export type RevokeResult = { status: "ok"; affected: number } | { status: "skipped"; reason: "no-secret" | "bad-id" | "sidecar-down" | `http-${number}` };

/**
 * Q8: попросить сайдкар переоценить права открытых WS-сессий файла (всех или одного userId): повторный ws-auth →
 * закрыть (доступа нет) или понизить до readOnly. Звать после смены CanvasMember / linkAccess / кодов прав,
 * блокировки/увольнения, logout (тогда — по каждому открытому файлу или без userId).
 * Никогда не бросает: сайдкар остановлен/секрета нет — не ошибка для CRM (переавторизация раз в 10 мин догонит).
 */
export async function revokeCanvasSessions(fileId: string, userId?: string | null): Promise<RevokeResult> {
  const secret = process.env.CANVAS_WS_SECRET || "";
  if (!secret) return { status: "skipped", reason: "no-secret" };
  if (!ID_RE.test(fileId) || (userId != null && !ID_RE.test(userId))) return { status: "skipped", reason: "bad-id" };
  try {
    const res = await fetch(`${sidecarUrl()}/ws-internal/revoke`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-canvas-internal": secret },
      body: JSON.stringify(userId ? { fileId, userId } : { fileId }),
      signal: AbortSignal.timeout(5000),
    });
    if (res.status !== 200) {
      console.warn(`[canvas] revoke ${fileId}: сайдкар ответил ${res.status}`);
      return { status: "skipped", reason: `http-${res.status}` };
    }
    const b = (await res.json().catch(() => ({}))) as { affected?: number };
    return { status: "ok", affected: Number(b.affected ?? 0) };
  } catch {
    return { status: "skipped", reason: "sidecar-down" };
  }
}

/**
 * п.6 (13.11): комментарии файла изменились → сайдкар 0.2.x рассылает stateless «comments-changed» в комнаты файла
 * (POST /ws-internal/broadcast, секрет + loopback). Сайдкар 0.1.x отвечает 404 — молча (клиенты догонят опросом / /live).
 * Никогда не бросает и не ждёт дольше 2 с.
 */
export async function broadcastCommentsChanged(fileId: string): Promise<boolean> {
  const secret = process.env.CANVAS_WS_SECRET || "";
  if (!secret || !ID_RE.test(fileId)) return false;
  try {
    const res = await fetch(`${sidecarUrl()}/ws-internal/broadcast`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-canvas-internal": secret },
      body: JSON.stringify({ fileId, type: "comments-changed" }),
      signal: AbortSignal.timeout(2000),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

/**
 * PUT|POST /api/canvas/:id/doc (engine=yjs). Сайдкар держит документ → проксируем; иначе — слияние на диске под локом.
 * version при проксировании — текущий (CanvasFile.version вырастет, когда сайдкар сохранит и вызовет /ws-internal/stored).
 */
export async function saveYjsUpdate(user: SessionUser, id: string, update: Uint8Array): Promise<{ version: number; docSize: number }> {
  if (update.byteLength > YJS_DOC_MAX_BYTES) throw new CanvasError(413, "Документ больше 50 МБ");
  if (!isYjsUpdate(update)) throw new CanvasError(400, "Тело — не Yjs update");
  const row = await getCanvasFile(id);
  const viaSidecar = await sidecarApply(id, update, user.id);
  if (viaSidecar.status === "applied") return { version: row.version, docSize: viaSidecar.docSize };
  const saved = await withDocFileLock(id, async () => {
    const rel = relYjsDocPath(id);
    const doc = new Y.Doc();
    const disk = await readDocBin(rel);
    if (disk && disk.byteLength) Y.applyUpdate(doc, disk);
    Y.applyUpdate(doc, update);
    const data = Y.encodeStateAsUpdate(doc);
    await writeAtomicBytes(absFromRel(rel), data);
    const updated = await prisma.canvasFile.update({
      where: { id },
      data: { version: { increment: 1 }, docPath: rel, docSize: data.byteLength, elementCount: elementCountOf(doc), updatedById: user.id },
      select: { version: true },
    });
    doc.destroy();
    return { version: updated.version, docSize: data.byteLength, data };
  });
  // [интегратор, этап 2] Автоснимок как у мудборда: не чаще CANVAS_SNAPSHOT_MINUTES (10 мин) на пути «диск».
  // При живом сайдкаре автоснимки делает он (CANVAS_WS_AUTOSNAPSHOT_MS) через /ws-internal/versions.
  const everyMs = Math.max(1, Number(process.env.CANVAS_SNAPSHOT_MINUTES || 10)) * 60_000;
  if (!row.lastSnapshotAt || Date.now() - row.lastSnapshotAt.getTime() >= everyMs) {
    await createVersionFromBytes({ fileId: id, kind: "auto", label: "", authorId: user.id, data: saved.data }).catch((e) =>
      console.warn("[canvas-yjs] автоснимок не записан:", (e as Error).message),
    );
  }
  return { version: saved.version, docSize: asSize(saved.docSize) };
}

// ---------- ws-internal: сайдкар → CRM ----------

/** POST /ws-internal/stored: сайдкар записал doc.bin. */
export async function markStored(input: { fileId: string; docSize: number; elementCount: number; userIds: string[] }) {
  assertId(input.fileId, "fileId");
  await getCanvasFile(input.fileId);
  const last = [...input.userIds].reverse().find((u) => typeof u === "string" && ID_RE.test(u)) ?? null;
  const row = await prisma.canvasFile.update({
    where: { id: input.fileId },
    data: {
      version: { increment: 1 },
      docPath: relYjsDocPath(input.fileId),
      docSize: Math.max(0, Math.floor(input.docSize)),
      elementCount: Math.max(0, Math.floor(input.elementCount)),
      ...(last ? { updatedById: last } : {}),
    },
    select: { version: true },
  });
  return { version: row.version };
}

/** POST /ws-internal/versions: CRM пишет versions/<versionId>.bin и строку CanvasVersion (version = CanvasFile.version). */
export async function createVersionFromBytes(input: { fileId: string; kind: string; label: string; authorId: string | null; data: Uint8Array; ip?: string }) {
  assertId(input.fileId, "fileId");
  if (!(VERSION_KINDS as readonly string[]).includes(input.kind)) throw new CanvasError(400, "Некорректный kind");
  if (input.data.byteLength > YJS_DOC_MAX_BYTES) throw new CanvasError(413, "Снимок больше 50 МБ");
  if (!isYjsUpdate(input.data)) throw new CanvasError(400, "Снимок — не Yjs update");
  const authorId = input.authorId && ID_RE.test(input.authorId) ? input.authorId : null;
  const file = await getCanvasFile(input.fileId);
  const label = input.label.trim().slice(0, 120);
  const row = await prisma.canvasVersion.create({
    data: { fileId: input.fileId, version: file.version, label, kind: input.kind, docPath: "", authorId },
  });
  const rel = relVersionPath(input.fileId, row.id);
  try {
    await writeAtomicBytes(absFromRel(rel), input.data);
  } catch (e) {
    await prisma.canvasVersion.delete({ where: { id: row.id } }).catch(() => null);
    throw e;
  }
  await prisma.canvasVersion.update({ where: { id: row.id }, data: { docPath: rel, docSize: input.data.byteLength } });
  await prisma.canvasFile.update({ where: { id: input.fileId }, data: { lastSnapshotAt: row.createdAt } });
  await audit({ userId: authorId, action: "canvas.version", entity: "canvas", entityId: input.fileId, details: `${input.kind}${label ? `: ${label}` : ""}`, ip: input.ip });
  return { id: row.id, version: row.version, createdAt: row.createdAt.toISOString() };
}

/** GET /ws-internal/versions?fileId= — новые сверху. */
export async function listVersionsInternal(fileId: string) {
  assertId(fileId, "fileId");
  await getCanvasFile(fileId);
  const rows = await prisma.canvasVersion.findMany({ where: { fileId }, orderBy: { createdAt: "desc" }, take: 500 });
  return rows.map((v) => ({
    id: v.id, version: v.version, kind: v.kind, label: v.label, authorId: v.authorId, createdAt: v.createdAt.toISOString(), docSize: asSize(v.docSize),
  }));
}

/** GET /ws-internal/versions/:versionId/bin — байты снимка (.bin, только из каталога своего файла). */
export async function readVersionBytes(versionId: string, fileId?: string | null): Promise<Uint8Array> {
  assertId(versionId, "versionId");
  const row = await prisma.canvasVersion.findUnique({ where: { id: versionId } });
  if (!row || (fileId && row.fileId !== fileId)) throw new CanvasError(404, "Версия не найдена");
  const expected = relVersionPath(row.fileId, row.id);
  if (row.docPath !== expected) throw new CanvasError(404, "Снимок версии не в формате yjs");
  try {
    return new Uint8Array(await readFile(/* turbopackIgnore: true */ absFromRel(expected)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new CanvasError(404, "Файл снимка не найден");
    throw e;
  }
}

/** POST /ws-internal/restore: роль editor|owner по userId (canvasRoleFor) + аудит canvas.version.restore. */
export async function authorizeRestore(input: { fileId: string; versionId: string; userId: string | null; ip?: string }) {
  assertId(input.fileId, "fileId");
  assertId(input.versionId, "versionId");
  const user = input.userId && ID_RE.test(input.userId) ? await sessionUserById(input.userId) : null;
  if (!user) throw new CanvasError(403, "Нет пользователя");
  const role = await canvasRoleFor(user, input.fileId); // 404, если файла нет/в корзине
  if (role !== "editor" && role !== "owner") throw new CanvasError(403, "Восстанавливать могут редактор и владелец");
  const v = await prisma.canvasVersion.findUnique({ where: { id: input.versionId } });
  if (!v || v.fileId !== input.fileId) throw new CanvasError(404, "Версия не найдена");
  await audit({ userId: user.id, action: "canvas.version.restore", entity: "canvas", entityId: input.fileId, details: `${v.id} (v${v.version}${v.label ? `, ${v.label}` : ""})`, ip: input.ip });
  return { ok: true as const };
}

// ---------- [интегратор, этап 2] восстановление версии без сайдкара (REST) ----------

/**
 * POST /api/canvas/:id/versions/:versionId/restore (canvas.edit): pre-restore снимок текущего doc.bin →
 * «вперёд» к снимку версии (restoreSnapshot) → обычный saveYjsUpdate (сайдкар, если жив, иначе диск под локом).
 * При живом сайдкаре клиент восстанавливает через /canvas-ws/api/versions/restore; этот путь — запасной.
 */
export async function restoreYjsVersionRest(user: SessionUser, fileId: string, versionId: string, ip?: string) {
  const { docToSnapshot, restoreSnapshot } = await import("@/lib/canvas-ydoc");
  const target = await readVersionBytes(versionId, fileId);
  const cur = await loadYjsDoc(fileId);
  await createVersionFromBytes({ fileId, kind: "pre-restore", label: "", authorId: user.id, data: cur.data });
  const doc = new Y.Doc();
  if (cur.data.byteLength) Y.applyUpdate(doc, cur.data);
  const before = Y.encodeStateVector(doc);
  const vdoc = new Y.Doc();
  Y.applyUpdate(vdoc, target);
  restoreSnapshot(doc, docToSnapshot(vdoc), "restore");
  const update = Y.encodeStateAsUpdate(doc, before);
  doc.destroy();
  vdoc.destroy();
  const v = await prisma.canvasVersion.findUnique({ where: { id: versionId } });
  await audit({ userId: user.id, action: "canvas.version.restore", entity: "canvas", entityId: fileId, details: `${versionId} (v${v?.version ?? "?"}${v?.label ? `, ${v.label}` : ""}) rest`, ip });
  return saveYjsUpdate(user, fileId, update);
}
