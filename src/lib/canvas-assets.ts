import { createHash } from "crypto";
import { rename, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "./prisma";
import { assertInside, fileRoot, readFileHead, readStoredFile, saveUpload, sniffMime } from "./files";
import { CanvasError, getCanvasFile } from "./canvas";
import type { SessionUser } from "./types";
// Node 20 (51): здесь только /core пакета (без jsdom); processCanvasUpload — в воркере сайдкара на Node 24 (canvas-worker.ts).
import { acceptList, AssetError, isAssetError, limitsFromEnv, sniffMedia } from "@videal-doc/canvas-assets/core";
import type { ProcessedUpload } from "@videal-doc/canvas-assets";
import { callCanvasWorker } from "./canvas-worker";
import { adoptCanvasUpload, CANVAS_INMEM_MAX_BYTES, type AssembledUpload } from "./canvas-upload";
import { readFile, stat as statFile } from "fs/promises";
import { ttfFiles } from "@videal-doc/canvas-fonts";
import {
  CANVAS_IMAGE_ACCEPT,
  CANVAS_IMAGE_MIMES,
  CANVAS_STILL_FRAME_MIMES,
  formatMb,
  parseMaxImageMb,
  type CanvasLimits,
} from "./canvas-media";

export { CANVAS_IMAGE_MIMES };

/** Фото холста: JPEG/PNG/WebP/GIF (canvas-media.ts) через files.ts (MIME + магические байты), лимит CANVAS_MAX_IMAGE_MB (умолч. 25). */
export const CANVAS_MAX_IMAGE_BYTES = Math.round(parseMaxImageMb(process.env.CANVAS_MAX_IMAGE_MB) * 1024 * 1024);
/** Для sniffMime/saveUpload: GIF разрешён только здесь (общий allowlist files.ts не расширяем). */
const CANVAS_EXTRA_MIMES: Record<string, string[]> = { "image/gif": [".gif"] };

/**
 * 2.1b: HEIC/видео/SVG — через @videal-doc/canvas-assets, каждое за своим флагом:
 * HEIC (libheif-js, решение SEO 22:52) и SVG (санитайз) — включены, выключаются CANVAS_ACCEPT_HEIC=0 / CANVAS_ACCEPT_SVG=0;
 * видео — выключено до решения владельца по лимиту (PLAN §9.11 №7), включается CANVAS_ACCEPT_VIDEO=1.
 * Лимиты — один источник: limitsFromEnv (CANVAS_MAX_IMAGE_MB/HEIC_MB/SVG_MB/VIDEO_MB).
 */
const PIPE_LIMITS = limitsFromEnv(process.env, { imageBytes: CANVAS_MAX_IMAGE_BYTES });
const flag = (v: string | undefined, dflt: boolean) => (v === undefined || v === "" ? dflt : v === "1" || v === "true");
export const CANVAS_ACCEPT = {
  gif: true,
  heic: flag(process.env.CANVAS_ACCEPT_HEIC, true),
  video: flag(process.env.CANVAS_ACCEPT_VIDEO, false),
  svg: flag(process.env.CANVAS_ACCEPT_SVG, true),
};
/** Наибольший лимит среди включённых типов — для раннего 413 по Content-Length. */
export const CANVAS_MAX_UPLOAD_BYTES = Math.max(
  CANVAS_MAX_IMAGE_BYTES,
  CANVAS_ACCEPT.heic ? PIPE_LIMITS.heicBytes : 0,
  CANVAS_ACCEPT.video ? PIPE_LIMITS.videoBytes + PIPE_LIMITS.posterBytes : 0,
  CANVAS_ACCEPT.svg ? PIPE_LIMITS.svgBytes : 0,
);
const PIPE_MIMES: Record<string, string[]> = { ...CANVAS_EXTRA_MIMES, "image/heic": [".heic", ".heif"], "video/mp4": [".mp4"], "video/webm": [".webm"], "video/quicktime": [".mov"], "image/svg+xml": [".svg"] };

export function canvasLimits(): CanvasLimits {
  // Единый список типов для UI и сервера — из пакета (acceptList), лимиты — из limitsFromEnv.
  const list = acceptList(CANVAS_ACCEPT);
  return {
    maxImageBytes: CANVAS_MAX_IMAGE_BYTES,
    imageMimes: list.mimes,
    accept: list.inputAccept,
    label: list.hint.replace(/^Подходят /, ""),
    heic: { enabled: CANVAS_ACCEPT.heic, maxBytes: PIPE_LIMITS.heicBytes, browserConvert: process.env.CANVAS_HEIC_BROWSER !== "0" },
    video: { enabled: CANVAS_ACCEPT.video, maxBytes: PIPE_LIMITS.videoBytes },
    svg: { enabled: CANVAS_ACCEPT.svg, maxBytes: PIPE_LIMITS.svgBytes },
  };
}
/** Как SVG_RESPONSE_HEADERS пакета (node/svg.js): корень пакета тянет jsdom и на Node 20 не грузится. */
export const SVG_RESPONSE_HEADERS = Object.freeze({
  "Content-Type": "image/svg+xml; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
});

/** AssetError пакета → CanvasError CRM (тот же статус 413/415/422/503 и русский текст). */
function toCanvasError(e: unknown): never {
  if (isAssetError(e)) throw new CanvasError((e as AssetError).status, (e as AssetError).message);
  throw e;
}

/** HEIC / видео / SVG: конвертированная копия на холст + оригинал/постер (SCHEMA v1.2 §3.4). */
async function uploadViaPipeline(user: SessionUser, canvasId: string, file: { buffer: Buffer; name: string }, key: string, sha256: string, poster: Buffer | null) {
  let r: ProcessedUpload;
  try {
    r = await callCanvasWorker<ProcessedUpload>("process-upload", {
      input: { bytes: file.buffer, name: file.name },
      options: { limits: PIPE_LIMITS, accept: CANVAS_ACCEPT, videoPoster: poster ? { png: poster } : null, fontFiles: ttfFiles() },
    });
  } catch (e) {
    toCanvasError(e);
  }
  const save = (p: { bytes: Uint8Array; mime: string; name: string }) =>
    saveUpload({ buffer: Buffer.from(p.bytes), originalName: p.name, declaredMime: p.mime, userId: user.id, maxBytes: CANVAS_MAX_UPLOAD_BYTES, extraMimes: PIPE_MIMES });
  const stored = await save(r.asset);
  const original = r.original ? await save(r.original) : null;
  const poster2 = r.poster ? await save(r.poster) : null;
  const created = await prisma.canvasAsset.create({
    data: {
      fileId: canvasId,
      assetKey: key,
      storedFileId: stored.id,
      // Превью для холста/списка: постер видео и PNG для SVG; HEIC→JPEG превью делает makeCanvasPreview ниже (как для JPEG).
      previewStoredFileId: poster2?.id ?? null,
      posterFileId: poster2?.id ?? null,
      originalFileId: original?.id ?? null,
      kind: r.kind,
      name: file.name.slice(0, 200),
      sha256,
      mime: r.asset.mime,
      width: r.asset.width,
      height: r.asset.height,
      createdById: user.id,
    },
  });
  return { id: created.id, key, mime: r.asset.mime, kind: r.kind, width: r.asset.width, height: r.asset.height, warnings: r.warnings, reused: false };
}
export const CANVAS_PREVIEW_PX = 1600;
const KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

export function isAssetKey(key: string) {
  return KEY_RE.test(key);
}

type SharpFn = typeof import("sharp").default;
let sharpMod: SharpFn | null | undefined;
async function loadSharp(): Promise<SharpFn | null> {
  if (sharpMod !== undefined) return sharpMod;
  try {
    const mod = (await import("sharp")) as unknown as { default?: SharpFn } & SharpFn;
    sharpMod = (mod.default ?? mod) as SharpFn;
    sharpMod.cache(false);
    sharpMod.concurrency(1);
  } catch (error) {
    console.warn("[canvas] sharp недоступен, превью не будет:", (error as Error).message);
    sharpMod = null;
  }
  return sharpMod;
}

export async function makeCanvasPreview(buffer: Buffer, mime: string) {
  const sharp = await loadSharp();
  if (!sharp) return { width: 0, height: 0, preview: null as Buffer | null, previewMime: mime };
  // GIF: только первый кадр (pages: 1) → PNG; на холст всегда идёт этот кадр, оригинал — по клику.
  const still = CANVAS_STILL_FRAME_MIMES.includes(mime);
  const img = sharp(buffer, { failOn: "error", limitInputPixels: 120_000_000, ...(still ? { pages: 1 } : {}) }).rotate();
  const meta = await img.metadata();
  let width = meta.width ?? 0;
  let height = meta.pageHeight ?? meta.height ?? 0;
  if (meta.orientation && meta.orientation >= 5) [width, height] = [height, width];
  if (still) {
    const out = await img.resize({ width: CANVAS_PREVIEW_PX, height: CANVAS_PREVIEW_PX, fit: "inside", withoutEnlargement: true }).png().toBuffer();
    return { width, height, preview: out as Buffer | null, previewMime: "image/png" };
  }
  if (Math.max(width, height) <= CANVAS_PREVIEW_PX && buffer.length <= 2 * 1024 * 1024) {
    return { width, height, preview: null, previewMime: mime };
  }
  const resized = img.resize({ width: CANVAS_PREVIEW_PX, height: CANVAS_PREVIEW_PX, fit: "inside", withoutEnlargement: true });
  const out = meta.hasAlpha ? await resized.webp({ quality: 85 }).toBuffer() : await resized.jpeg({ quality: 85, mozjpeg: true }).toBuffer();
  return { width, height, preview: out, previewMime: meta.hasAlpha ? "image/webp" : "image/jpeg" };
}

/**
 * Загрузка фото. key — id файла для Excalidraw: по умолчанию sha256 содержимого (адресация по содержимому),
 * поэтому повторная вставка/копия холста/версии не дублируют байты. Тот же sha256 на другом холсте —
 * переиспользуем StoredFile без новой записи на диск.
 */
export async function uploadCanvasAsset(
  user: SessionUser,
  canvasId: string,
  file: { buffer: Buffer; name: string; type: string },
  wantedKey?: string | null,
  poster?: Buffer | null,
) {
  await getCanvasFile(canvasId);
  if (file.buffer.length === 0) throw new CanvasError(400, "Пустой файл");
  const pipeKind = sniffMedia(file.buffer, file.name).kind;
  if (pipeKind === "heic" || pipeKind === "video" || pipeKind === "svg") {
    const sha256 = createHash("sha256").update(file.buffer).digest("hex");
    const key = wantedKey && isAssetKey(wantedKey) ? wantedKey : sha256.slice(0, 40);
    const existing = await prisma.canvasAsset.findUnique({ where: { fileId_assetKey: { fileId: canvasId, assetKey: key } } });
    if (existing) return { id: existing.id, key, mime: existing.mime, kind: existing.kind, width: existing.width, height: existing.height, reused: true };
    return uploadViaPipeline(user, canvasId, file, key, sha256, poster ?? null);
  }
  if (file.buffer.length > CANVAS_MAX_IMAGE_BYTES) {
    throw new CanvasError(413, `Фото больше ${formatMb(CANVAS_MAX_IMAGE_BYTES)}`);
  }
  const mime = sniffMime(file.buffer, file.type || "", file.name || "image", CANVAS_EXTRA_MIMES);
  if (!mime || !CANVAS_IMAGE_MIMES.includes(mime)) throw new CanvasError(415, `Можно только ${canvasLimits().label}`);
  const sha256 = createHash("sha256").update(file.buffer).digest("hex");
  const key = wantedKey && isAssetKey(wantedKey) ? wantedKey : sha256.slice(0, 40);

  const existing = await prisma.canvasAsset.findUnique({ where: { fileId_assetKey: { fileId: canvasId, assetKey: key } } });
  if (existing) return { id: existing.id, key, mime: existing.mime, kind: existing.kind, width: existing.width, height: existing.height, reused: true };

  const same = await prisma.canvasAsset.findFirst({ where: { sha256 }, orderBy: { createdAt: "asc" } });
  if (same) {
    const created = await prisma.canvasAsset.create({
      data: {
        fileId: canvasId,
        assetKey: key,
        storedFileId: same.storedFileId,
        previewStoredFileId: same.previewStoredFileId,
        posterFileId: same.posterFileId,
        originalFileId: same.originalFileId,
        kind: same.kind,
        sha256,
        mime: same.mime,
        width: same.width,
        height: same.height,
        createdById: user.id,
      },
    });
    return { id: created.id, key, mime: same.mime, kind: same.kind, width: same.width, height: same.height, reused: true };
  }

  let meta: Awaited<ReturnType<typeof makeCanvasPreview>>;
  try {
    meta = await makeCanvasPreview(file.buffer, mime);
  } catch {
    throw new CanvasError(415, "Не удалось прочитать картинку");
  }
  const ext = mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : mime === "image/gif" ? ".gif" : ".jpg";
  const base = (file.name || "photo").replace(/\.[^.]+$/, "").slice(0, 80) || "photo";
  let original;
  try {
    original = await saveUpload({
      buffer: file.buffer,
      originalName: `${base}${ext}`,
      declaredMime: mime,
      userId: user.id,
      maxBytes: CANVAS_MAX_IMAGE_BYTES,
      extraMimes: CANVAS_EXTRA_MIMES,
    });
  } catch (error) {
    throw new CanvasError(415, (error as Error).message || "Файл не принят");
  }
  let previewId: string | null = null;
  if (meta.preview) {
    const pExt = meta.previewMime === "image/webp" ? ".webp" : meta.previewMime === "image/png" ? ".png" : ".jpg";
    const preview = await saveUpload({
      buffer: meta.preview,
      originalName: `${base}-preview${pExt}`,
      declaredMime: meta.previewMime,
      userId: user.id,
      maxBytes: CANVAS_MAX_IMAGE_BYTES,
    });
    previewId = preview.id;
  }
  const isGif = mime === "image/gif";
  const created = await prisma.canvasAsset.create({
    data: {
      fileId: canvasId,
      assetKey: key,
      // GIF: на холст идёт первый кадр PNG (постер), оригинал — originalFileId / ?original=1.
      storedFileId: isGif && previewId ? previewId : original.id,
      previewStoredFileId: previewId,
      posterFileId: isGif ? previewId : null,
      originalFileId: isGif ? original.id : null,
      kind: isGif ? "gif" : "image",
      sha256,
      mime,
      width: meta.width,
      height: meta.height,
      createdById: user.id,
    },
  });
  // id = CanvasAsset.id — его кладёт в узел image дизайн-редактор (SCHEMA §2.2 Q3); key — для Excalidraw.
  return { id: created.id, key, mime, kind: isGif ? "gif" : "image", width: meta.width, height: meta.height, reused: false };
}

/**
 * Файл, собранный из кусков (canvas-upload.ts). До CANVAS_INMEM_MAX_BYTES (64 МБ) — прежний путь целиком в памяти.
 * Больше: видео — оригинал переносится как есть, на холст — постер из браузера; фото JPEG/PNG/WebP/GIF — оригинал как есть,
 * превью ≤1600 px строит sharp прямо из файла (не грузит файл в память, лимит 120 Мп); HEIC и SVG больше 64 МБ — 413
 * (их конвертация/очистка идёт в памяти; HEIC браузер обычно сам переводит в JPEG до отправки).
 */
export async function uploadCanvasAssetFromPath(user: SessionUser, canvasId: string, u: AssembledUpload, wantedKey?: string | null, poster?: Buffer | null) {
  await getCanvasFile(canvasId);
  if (u.size <= CANVAS_INMEM_MAX_BYTES) {
    const buffer = await readFile(/* turbopackIgnore: true */ u.path);
    return uploadCanvasAsset(user, canvasId, { buffer, name: u.name, type: u.type }, wantedKey, poster);
  }
  const head = await readFileHead(u.path);
  const kind = sniffMedia(head, u.name).kind;
  const key = wantedKey && isAssetKey(wantedKey) ? wantedKey : u.sha256.slice(0, 40);
  const existing = await prisma.canvasAsset.findUnique({ where: { fileId_assetKey: { fileId: canvasId, assetKey: key } } });
  if (existing) return { id: existing.id, key, mime: existing.mime, kind: existing.kind, width: existing.width, height: existing.height, reused: true };
  const big = formatMb(CANVAS_INMEM_MAX_BYTES);
  if (kind === "heic") throw new CanvasError(413, `HEIC больше ${big} сервер не конвертирует — сохраните фото как JPEG`);
  if (kind === "svg") throw new CanvasError(413, `SVG больше ${big} не принимаем: очистка SVG идёт в памяти`);
  const base = (u.name || "file").replace(/\.[^.]+$/, "").slice(0, 80) || "file";
  if (kind === "video") {
    if (!CANVAS_ACCEPT.video) throw new CanvasError(415, "Видео выключено");
    if (u.size > PIPE_LIMITS.videoBytes) throw new CanvasError(413, `Видео больше ${formatMb(PIPE_LIMITS.videoBytes)}`);
    const vmime = sniffMedia(head, u.name).mime || "video/mp4";
    const ext = vmime === "video/webm" ? ".webm" : vmime === "video/quicktime" ? ".mov" : ".mp4";
    let posterMeta: { width: number; height: number } | null = null;
    if (poster && poster.length) {
      if (poster.length > PIPE_LIMITS.posterBytes) throw new CanvasError(413, `Постер видео больше ${formatMb(PIPE_LIMITS.posterBytes)}`);
      const sharp = await loadSharp();
      const m = sharp ? await sharp(poster, { failOn: "error", limitInputPixels: 120_000_000 }).metadata().catch(() => null) : null;
      if (!m || m.format !== "png") throw new CanvasError(422, "Постер видео должен быть PNG");
      posterMeta = { width: m.width ?? 0, height: m.height ?? 0 };
    }
    const video = await adoptCanvasUpload(u, { originalName: `${base}${ext}`, userId: user.id, mime: vmime });
    const posterRec = poster && posterMeta ? await saveUpload({ buffer: poster, originalName: `${base}-poster.png`, declaredMime: "image/png", userId: user.id, maxBytes: PIPE_LIMITS.posterBytes }) : null;
    const created = await prisma.canvasAsset.create({
      data: {
        fileId: canvasId,
        assetKey: key,
        storedFileId: posterRec?.id ?? video.id,
        previewStoredFileId: posterRec?.id ?? null,
        posterFileId: posterRec?.id ?? null,
        originalFileId: posterRec ? video.id : null,
        kind: "video",
        name: u.name.slice(0, 200),
        sha256: u.sha256,
        mime: vmime,
        width: posterMeta?.width ?? 0,
        height: posterMeta?.height ?? 0,
        createdById: user.id,
      },
    });
    const warnings = posterRec ? [] : ["Нет кадра-превью видео (браузер не прислал постер)"];
    return { id: created.id, key, mime: vmime, kind: "video", width: created.width, height: created.height, warnings, reused: false };
  }
  if (u.size > CANVAS_MAX_IMAGE_BYTES) throw new CanvasError(413, `Фото больше ${formatMb(CANVAS_MAX_IMAGE_BYTES)}`);
  const mime = sniffMime(head, u.type || "", u.name || "image", CANVAS_EXTRA_MIMES);
  if (!mime || !CANVAS_IMAGE_MIMES.includes(mime)) throw new CanvasError(415, `Можно только ${canvasLimits().label}`);
  const sharp = await loadSharp();
  if (!sharp) throw new CanvasError(503, "Обработка фото недоступна");
  let width = 0, height = 0, preview: Buffer, previewMime: string;
  try {
    const still = CANVAS_STILL_FRAME_MIMES.includes(mime);
    const img = sharp(u.path, { failOn: "error", limitInputPixels: 120_000_000, sequentialRead: true, ...(still ? { pages: 1 } : {}) }).rotate();
    const meta = await img.metadata();
    width = meta.width ?? 0;
    height = meta.pageHeight ?? meta.height ?? 0;
    if (meta.orientation && meta.orientation >= 5) [width, height] = [height, width];
    const resized = img.resize({ width: CANVAS_PREVIEW_PX, height: CANVAS_PREVIEW_PX, fit: "inside", withoutEnlargement: true });
    const alpha = still || meta.hasAlpha;
    preview = alpha ? await (still ? resized.png() : resized.webp({ quality: 85 })).toBuffer() : await resized.jpeg({ quality: 85, mozjpeg: true }).toBuffer();
    previewMime = still ? "image/png" : alpha ? "image/webp" : "image/jpeg";
  } catch {
    throw new CanvasError(415, "Не удалось прочитать картинку (повреждена или больше 120 Мп)");
  }
  const ext = mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : mime === "image/gif" ? ".gif" : ".jpg";
  const original = await adoptCanvasUpload(u, { originalName: `${base}${ext}`, userId: user.id, mime });
  const pExt = previewMime === "image/webp" ? ".webp" : previewMime === "image/png" ? ".png" : ".jpg";
  const prev = await saveUpload({ buffer: preview, originalName: `${base}-preview${pExt}`, declaredMime: previewMime, userId: user.id, maxBytes: CANVAS_MAX_IMAGE_BYTES });
  const isGif = mime === "image/gif";
  const created = await prisma.canvasAsset.create({
    data: {
      fileId: canvasId,
      assetKey: key,
      storedFileId: isGif ? prev.id : original.id,
      previewStoredFileId: prev.id,
      posterFileId: isGif ? prev.id : null,
      originalFileId: isGif ? original.id : null,
      kind: isGif ? "gif" : "image",
      sha256: u.sha256,
      mime,
      width,
      height,
      createdById: user.id,
    },
  });
  return { id: created.id, key, mime, kind: isGif ? "gif" : "image", width, height, reused: false };
}

/** Для отдачи потоком (GET assets): путь на диске без чтения в память. */
export async function openCanvasAsset(canvasId: string, key: string, original: boolean) {
  await getCanvasFile(canvasId);
  if (!isAssetKey(key)) throw new CanvasError(404, "Фото не найдено");
  const asset =
    (await prisma.canvasAsset.findUnique({ where: { fileId_assetKey: { fileId: canvasId, assetKey: key } } })) ??
    (await prisma.canvasAsset.findFirst({ where: { id: key, fileId: canvasId } }));
  if (!asset) throw new CanvasError(404, "Фото не найдено");
  const fromOriginal = original && Boolean(asset.originalFileId);
  const id = fromOriginal ? asset.originalFileId! : !original && asset.previewStoredFileId ? asset.previewStoredFileId : asset.storedFileId;
  const rec = await prisma.storedFile.findUnique({ where: { id } });
  if (!rec || rec.path.includes("..") || path.isAbsolute(rec.path)) throw new CanvasError(404, "Файл фото пропал с диска");
  const abs = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), rec.path));
  const st = await statFile(/* turbopackIgnore: true */ abs).catch(() => null);
  if (!st) throw new CanvasError(404, "Файл фото пропал с диска");
  return { abs, size: st.size, mime: rec.mimeType, name: rec.originalName, download: fromOriginal };
}

export async function readCanvasAsset(canvasId: string, key: string, original: boolean) {
  await getCanvasFile(canvasId);
  if (!isAssetKey(key)) throw new CanvasError(404, "Фото не найдено");
  // key (Excalidraw fileId) или CanvasAsset.id (assetId дизайн-файла, этап 2) — только в пределах этого холста.
  const asset =
    (await prisma.canvasAsset.findUnique({ where: { fileId_assetKey: { fileId: canvasId, assetKey: key } } })) ??
    (await prisma.canvasAsset.findFirst({ where: { id: key, fileId: canvasId } }));
  if (!asset) throw new CanvasError(404, "Фото не найдено");
  // QA BUG-21-05: ?original=1 — исходник, если на холст шла копия (HEIC→JPEG: originalFileId), иначе сам файл;
  // без original — превью (если есть), иначе файл холста.
  const fromOriginal = original && Boolean(asset.originalFileId);
  const id = fromOriginal ? asset.originalFileId! : !original && asset.previewStoredFileId ? asset.previewStoredFileId : asset.storedFileId;
  const stored = await readStoredFile(id);
  if (!stored) throw new CanvasError(404, "Файл фото пропал с диска");
  return { buffer: stored.buffer, mime: stored.rec.mimeType, name: stored.rec.originalName, download: fromOriginal };
}

/** Превью для списка: PNG ≤ 1 МБ от клиента. Одна запись StoredFile на холст, байты перезаписываются (без накопления). */
export async function saveCanvasThumb(user: SessionUser, canvasId: string, buffer: Buffer) {
  const row = await getCanvasFile(canvasId);
  if (buffer.length === 0 || buffer.length > 1024 * 1024) throw new CanvasError(413, "Превью больше 1 МБ");
  const mime = sniffMime(buffer, "image/png", "thumb.png");
  if (mime !== "image/png") throw new CanvasError(415, "Превью должно быть PNG");
  if (row.thumbFileId) {
    const rec = await prisma.storedFile.findUnique({ where: { id: row.thumbFileId } });
    if (rec && !rec.path.includes("..") && !path.isAbsolute(rec.path)) {
      const abs = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), rec.path));
      const tmp = `${abs}.tmp`;
      await writeFile(/* turbopackIgnore: true */ tmp, buffer);
      await rename(/* turbopackIgnore: true */ tmp, abs);
      await prisma.storedFile.update({
        where: { id: rec.id },
        data: { size: buffer.length, sha256: createHash("sha256").update(buffer).digest("hex") },
      });
      return;
    }
  }
  const stored = await saveUpload({ buffer, originalName: "canvas-thumb.png", declaredMime: "image/png", userId: user.id, maxBytes: 1024 * 1024 });
  await prisma.canvasFile.update({ where: { id: canvasId }, data: { thumbFileId: stored.id } });
}

export async function readCanvasThumb(canvasId: string) {
  const row = await getCanvasFile(canvasId);
  if (!row.thumbFileId) throw new CanvasError(404, "Превью нет");
  // QA P2-20: запись StoredFile есть, а файла на диске нет (копия базы без файлов) — это «превью нет», не 500 «Не получилось сохранить»
  const stored = await readStoredFile(row.thumbFileId).catch((e: NodeJS.ErrnoException) => {
    if (e?.code === "ENOENT") return null;
    throw e;
  });
  if (!stored) throw new CanvasError(404, "Превью нет");
  return stored.buffer;
}
