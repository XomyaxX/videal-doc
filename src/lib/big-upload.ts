import { createHash, randomUUID, type Hash } from "crypto";
import { createWriteStream } from "fs";
import { mkdir, rename, rm, stat } from "fs/promises";
import path from "path";
import { pipeline } from "stream/promises";
import { Readable } from "stream";
import { prisma } from "./prisma";
import { assertInside, fileRoot, pruneTmpUploads, readFileHead, saveUpload, sniffMime } from "./files";
import { CRM_UPLOAD_CHUNK_BYTES, tooBigText } from "./upload-limits";

/**
 * Большие файлы CRM (до 5 ГБ): механизм кусков Холста, вынесенный в общий модуль.
 * Клиент шлёт куски ≤ 16 МБ по порядку, сервер дописывает их потоком в FILE_ROOT/<tmp>/<user>-<uploadId>/data.bin (/srv),
 * sha256 считается по ходу; в памяти — только текущий кусок. Готовый файл переносится rename-ом (та же ФС, без копии).
 */
export class UploadError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

import { asSize, dbSize, DB_INT_MAX } from "./file-size";
export { asSize, dbSize, DB_INT_MAX } from "./file-size";

/** Лимит вложений CRM: CRM_MAX_UPLOAD_MB из .env (на 51 — 5120), иначе AppSettings.maxUploadMb (как раньше). */
export function crmMaxUploadBytes(settings: { maxUploadMb?: number | null } | null | undefined, floorMb = 0) {
  const env = Number(process.env.CRM_MAX_UPLOAD_MB || 0);
  const mb = env > 0 ? env : Math.max(settings?.maxUploadMb || 32, floorMb);
  return Math.round(mb * 1024 * 1024);
}
export async function crmMaxUploadBytesNow(floorMb = 0) {
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" }, select: { maxUploadMb: true } });
  return crmMaxUploadBytes(settings, floorMb);
}

/** До этого размера файлы по-прежнему читаются в память (превью PDF, вложения в письма, копия в личный архив). */
export const CRM_INMEM_MAX_BYTES = Math.round(Math.max(1, Number(process.env.CRM_INMEM_MAX_MB || 256) || 256) * 1024 * 1024);

const STATE_TTL_MS = 6 * 60 * 60 * 1000;
type UploadState = { hash: Hash; next: number; bytes: number; touched: number };
const g = globalThis as unknown as { __bigUploads?: Map<string, UploadState> };
const states = (g.__bigUploads ??= new Map());
function sweep() {
  const now = Date.now();
  for (const [k, s] of states) if (now - s.touched > STATE_TTL_MS) states.delete(k);
}

export type AssembledUpload = { path: string; dir: string; size: number; sha256: string; name: string; type: string };
type MkErr = (status: number, message: string) => Error;
const defErr: MkErr = (s, m) => new UploadError(s, m);

/**
 * Принять кусок. null — файл ещё не собран; на последнем куске — путь к готовому файлу (каталог убирает finishUpload).
 * Поля формы: uploadId, chunkIndex, chunkTotal, size, fileName (или name), mime, chunk (или opts.chunkField).
 */
export async function receiveChunk(opts: {
  userId: string;
  form: FormData;
  maxBytes: number;
  tooBig?: string;
  subdir: string;
  chunkField?: string;
  mkErr?: MkErr;
}): Promise<AssembledUpload | null> {
  const { form, maxBytes } = opts;
  const err = opts.mkErr || defErr;
  const tooBig = opts.tooBig || tooBigText(maxBytes);
  const uploadId = String(form.get("uploadId") || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  const chunkIndex = Number(form.get("chunkIndex"));
  const chunkTotal = Number(form.get("chunkTotal"));
  const size = Number(form.get("size"));
  const chunk = form.get(opts.chunkField || "chunk");
  if (!uploadId || !(chunk instanceof Blob) || chunk.size === 0 || chunk.size > CRM_UPLOAD_CHUNK_BYTES) throw err(400, "Нет куска файла");
  if (!Number.isInteger(chunkIndex) || !Number.isInteger(chunkTotal) || chunkIndex < 0 || chunkIndex >= chunkTotal) throw err(400, "Неверный кусок файла");
  if (!Number.isFinite(size) || size <= 0) throw err(400, "Нет размера файла — обновите страницу и загрузите ещё раз");
  if (size > maxBytes || chunkTotal > Math.ceil(maxBytes / CRM_UPLOAD_CHUNK_BYTES) * 4 + 1) throw err(413, tooBig);
  const key = `${opts.userId}-${uploadId}`.slice(0, 120);
  const dir = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), opts.subdir, key));
  const data = path.join(/* turbopackIgnore: true */ dir, "data.bin");
  if (chunkIndex === 0) {
    sweep();
    void pruneTmpUploads(opts.subdir);
    await rm(/* turbopackIgnore: true */ dir, { recursive: true, force: true });
    await mkdir(/* turbopackIgnore: true */ dir, { recursive: true });
    states.set(key, { hash: createHash("sha256"), next: 0, bytes: 0, touched: Date.now() });
  }
  const st = states.get(key);
  if (!st) throw err(409, "Загрузка прервалась — начните заново");
  if (chunkIndex !== st.next) throw err(409, "Куски пришли не по порядку — начните заново");
  if (st.bytes + chunk.size > maxBytes || st.bytes + chunk.size > size) {
    states.delete(key);
    await rm(/* turbopackIgnore: true */ dir, { recursive: true, force: true });
    throw err(413, tooBig);
  }
  const buf = Buffer.from(await chunk.arrayBuffer()); // ≤ 16 МБ
  st.hash.update(buf);
  await pipeline(Readable.from([buf]), createWriteStream(/* turbopackIgnore: true */ data, { flags: "a" }));
  st.next += 1;
  st.bytes += buf.length;
  st.touched = Date.now();
  if (chunkIndex < chunkTotal - 1) return null;
  states.delete(key);
  const real = (await stat(/* turbopackIgnore: true */ data)).size;
  if (real !== size || real !== st.bytes) {
    await rm(/* turbopackIgnore: true */ dir, { recursive: true, force: true });
    throw err(400, "Файл пришёл не целиком — загрузите ещё раз");
  }
  const name = String(form.get("fileName") || form.get("name") || (chunk instanceof File ? chunk.name : "") || "file").slice(0, 200);
  return { path: data, dir, size: real, sha256: st.hash.digest("hex"), name, type: String(form.get("mime") || "") };
}

export async function finishUpload(u: AssembledUpload | null) {
  if (u) await rm(/* turbopackIgnore: true */ u.dir, { recursive: true, force: true }).catch(() => null);
}

/** Готовый файл → StoredFile: тип по магическим байтам (как files.ts), файл переносится rename-ом. */
export async function adoptUpload(
  u: AssembledUpload,
  opts: { originalName: string; userId: string; extraMimes?: Record<string, string[]>; mime?: string; mkErr?: MkErr },
) {
  const err = opts.mkErr || defErr;
  const head = await readFileHead(u.path);
  const mime = opts.mime ?? sniffMime(head, u.type, opts.originalName, opts.extraMimes);
  if (!mime) throw err(415, "Этот тип файла нельзя загрузить");
  const id = randomUUID();
  const ext = path.extname(opts.originalName).toLowerCase() || "";
  const rel = `${id}${ext}`;
  const dir = fileRoot();
  await mkdir(dir, { recursive: true });
  const abs = assertInside(dir, path.join(/* turbopackIgnore: true */ dir, rel));
  await rename(/* turbopackIgnore: true */ u.path, abs);
  try {
    return await prisma.storedFile.create({
      data: { id, originalName: path.basename(opts.originalName).slice(0, 200), mimeType: mime, size: dbSize(u.size), path: rel, sha256: u.sha256, createdById: opts.userId },
    });
  } catch (error) {
    await rename(/* turbopackIgnore: true */ abs, u.path).catch(() => null);
    throw error;
  }
}

/** Настоящий размер StoredFile (для ≥ 2 ГБ в БД записано 2^31−1) — с диска. */
export async function storedFileAbs(rec: { path: string }) {
  if (!rec.path || rec.path.includes("..") || path.isAbsolute(rec.path)) return null;
  return assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), rec.path));
}
export async function storedFileRealSize(rec: { path: string; size: number | bigint }) {
  return asSize(rec.size);
}

const STAGED_TTL_MS = 24 * 60 * 60 * 1000;
/** Поле формы с файлом: File (как раньше, одним POST) или строка — id файла, уже загруженного кусками на /api/upload/chunk. */
export type FormFileEntry = File | string;
export function formFileEntries(form: FormData, ...names: string[]): FormFileEntry[] {
  const out: FormFileEntry[] = [];
  for (const n of names) {
    for (const v of form.getAll(n)) {
      if (v instanceof File) {
        if (v.size > 0) out.push(v);
      } else if (typeof v === "string" && /^staged:[0-9a-f-]{36}$/.test(v)) out.push(v);
    }
  }
  return out;
}
export function formFileEntry(form: FormData, name: string): FormFileEntry | null {
  return formFileEntries(form, name)[0] ?? null;
}
export function isFormFile(v: unknown): v is FormFileEntry {
  return (v instanceof File && v.size > 0) || (typeof v === "string" && /^staged:[0-9a-f-]{36}$/.test(v));
}
export function entryName(e: FormFileEntry) {
  return typeof e === "string" ? "" : e.name;
}

/** Сохранить поле формы как StoredFile: File — как раньше (saveUpload), staged:<id> — свой свежий файл из /api/upload/chunk. */
export async function saveFormFile(e: FormFileEntry, opts: { userId: string; maxBytes: number }) {
  if (typeof e !== "string") {
    if (e.size > opts.maxBytes) throw new UploadError(413, tooBigText(opts.maxBytes));
    // Одним POST (старая вкладка без загрузки частями) — не больше 256 МБ: тело такого запроса целиком в памяти.
    if (e.size > CRM_INMEM_MAX_BYTES) throw new UploadError(413, "Большой файл отправляется частями — обновите страницу (Ctrl+F5) и загрузите ещё раз");
    return saveUpload({ buffer: Buffer.from(await e.arrayBuffer()), originalName: e.name, declaredMime: e.type, userId: opts.userId, maxBytes: opts.maxBytes });
  }
  const id = e.slice("staged:".length);
  const rec = await prisma.storedFile.findUnique({ where: { id } });
  if (!rec || rec.createdById !== opts.userId || Date.now() - rec.createdAt.getTime() > STAGED_TTL_MS) {
    throw new UploadError(400, "Загруженный файл не найден — загрузите его ещё раз");
  }
  if ((await storedFileRealSize(rec)) > opts.maxBytes) throw new UploadError(413, tooBigText(opts.maxBytes));
  return rec;
}

export function uploadErrorStatus(e: unknown, fallback = 400) {
  return e instanceof UploadError ? e.status : fallback;
}

/**
 * Прочитать StoredFile в память, только если он ≤ CRM_INMEM_MAX_BYTES (256 МБ): для писем, превью, PDF авансов и копии в личный архив.
 * Большие файлы (до 5 ГБ) в память не читаются — вызывающий их пропускает (null) или отдаёт потоком.
 */
export async function readStoredFileSmall(id: string, maxBytes = CRM_INMEM_MAX_BYTES) {
  const rec = await prisma.storedFile.findUnique({ where: { id } });
  if (!rec) return null;
  const abs = await storedFileAbs(rec);
  if (!abs) return null;
  const st = await stat(/* turbopackIgnore: true */ abs).catch(() => null);
  if (!st || st.size > maxBytes) return null;
  const { readFile } = await import("fs/promises");
  return { rec, buffer: await readFile(/* turbopackIgnore: true */ abs) };
}

/** Вложение письма: файл ≤ 256 МБ — как раньше; больше — без вложения, в текст письма добавляется строка про ссылку. */
export async function mailAttachmentFor(rec: { id: string; originalName: string; mimeType: string; path: string; size: number | bigint }, buffer?: Buffer | null) {
  if (buffer) return { attachments: [{ filename: rec.originalName, content: buffer, contentType: rec.mimeType }], note: "" };
  const small = await readStoredFileSmall(rec.id);
  if (small) return { attachments: [{ filename: rec.originalName, content: small.buffer, contentType: rec.mimeType }], note: "" };
  const { formatBytesRu } = await import("./upload-limits");
  return { attachments: [] as { filename: string; content: Buffer; contentType?: string }[], note: `\nФайл «${rec.originalName}» большой (${formatBytesRu(await storedFileRealSize(rec))}) — он не вложен в письмо, откройте его в Видеал.Док.` };
}
