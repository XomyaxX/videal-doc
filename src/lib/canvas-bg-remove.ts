/**
 * Холст: «Убрать фон» у фото (как в Figma). Расчёт — локально на сервере, в воркере сайдкара videal-canvas-ws (Node 24,
 * 127.0.0.1:1237, op bg-remove): BiRefNet_lite (MIT) через onnxruntime-node на CPU, очередь по одной задаче. Фото наружу не уходит.
 * Здесь — задачи CRM: POST создаёт задачу и сразу отвечает 202 (длинный запрос не упирается в тайм-ауты прокси), GET — прогресс.
 * Результат — новый CanvasAsset (PNG с прозрачностью); исходный ассет не меняется. Узел переключает клиент одной
 * LOCAL-транзакцией (assetId ← новый, bgSourceAssetId ← исходный) — работают Ctrl+Z, «Вернуть фон» и realtime.
 * Повтор для того же фото берётся готовым (ключ ассета из sha256 исходника и версии модели).
 */
import { createHash, randomUUID } from "crypto";
import { prisma } from "./prisma";
import { readStoredFile, saveUpload } from "./files";
import { CanvasError, getCanvasFile } from "./canvas";
import { makeCanvasPreview } from "./canvas-assets";
import { callCanvasWorker } from "./canvas-worker";
import type { SessionUser } from "./types";

export const BG_MODEL_TAG = "birefnet-lite-232";
const BG_MIMES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
/** До этого размера в воркер идёт исходник фото, больше — превью (1600 px): JSON-канал воркера ≤ 120 МБ. */
export const BG_MAX_SOURCE_BYTES = 64 * 1024 * 1024;
const BG_MAX_RESULT_BYTES = 256 * 1024 * 1024;
const JOB_TTL_MS = 10 * 60_000;

export type BgJobState = "queued" | "running" | "saving" | "done" | "error";
export type BgJobResult = { assetId: string; width: number; height: number; sourceAssetId: string; reused: boolean; ms?: number };
export type BgJob = {
  id: string;
  canvasId: string;
  userId: string;
  sourceAssetId: string;
  state: BgJobState;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  result?: BgJobResult;
  error?: { status: number; message: string };
};
export type BgJobView = {
  jobId: string;
  state: BgJobState;
  percent: number;
  stage: string;
  position: number;
  etaMs: number | null;
  result?: BgJobResult;
  error?: string;
};

type Store = { jobs: Map<string, BgJob> };
const g = globalThis as unknown as { __vdBgRemove?: Store };
const store: Store = (g.__vdBgRemove ??= { jobs: new Map() });

function gc(now = Date.now()) {
  for (const [id, j] of store.jobs) if (j.finishedAt && now - j.finishedAt > JOB_TTL_MS) store.jobs.delete(id);
}

/** Ключ результата: детерминирован от исходника и модели (A-Za-z0-9, проходит isAssetKey). */
export function bgResultKey(sourceSha256: string, sourceId: string) {
  return "bg" + createHash("sha256").update(`${sourceSha256 || sourceId}|${BG_MODEL_TAG}`).digest("hex").slice(0, 38);
}

export function bgSourceOk(asset: { kind?: string | null; mime?: string | null }) {
  const kind = asset.kind || "image";
  return (kind === "image" || kind === "gif") && BG_MIMES.includes(asset.mime || "");
}

/** Процент для индикатора: этапы воркера + доля ожидаемого времени расчёта (средняя по последним фото). */
export function bgPercent(v: { state: BgJobState; stage?: string; elapsedMs?: number; avgMs?: number }) {
  if (v.state === "done") return 100;
  if (v.state === "error") return 0;
  if (v.state === "saving") return 96;
  if (v.state === "queued") return 2;
  const avg = Math.max(1000, v.avgMs || 15000);
  const run = Math.min(1, (v.elapsedMs || 0) / avg);
  if (v.stage === "encode") return 93;
  if (v.stage === "compose") return 90;
  if (v.stage === "infer") return Math.round(8 + 80 * run);
  return Math.round(3 + 5 * Math.min(1, run * 4));
}

const STAGE_LABEL: Record<string, string> = {
  queued: "В очереди",
  decode: "Читаю фото",
  infer: "Ищу передний план",
  compose: "Делаю прозрачность",
  encode: "Сохраняю PNG",
  saving: "Сохраняю PNG",
  done: "Готово",
  error: "Ошибка",
};

async function findReady(canvasId: string, key: string, sourceAssetId: string): Promise<BgJobResult | null> {
  const a = await prisma.canvasAsset.findUnique({ where: { fileId_assetKey: { fileId: canvasId, assetKey: key } } });
  return a ? { assetId: a.id, width: a.width, height: a.height, sourceAssetId, reused: true } : null;
}

async function runJob(job: BgJob, user: SessionUser, key: string) {
  try {
    const src = await prisma.canvasAsset.findFirst({ where: { id: job.sourceAssetId, fileId: job.canvasId } });
    if (!src) throw new CanvasError(404, "Фото не найдено");
    const rec = await prisma.storedFile.findUnique({ where: { id: src.storedFileId }, select: { size: true } });
    const useId = rec && rec.size > BG_MAX_SOURCE_BYTES && src.previewStoredFileId ? src.previewStoredFileId : src.storedFileId;
    const stored = await readStoredFile(useId);
    if (!stored) throw new CanvasError(404, "Файл фото пропал с диска");
    if (stored.buffer.length > BG_MAX_SOURCE_BYTES) throw new CanvasError(413, "Фото слишком большое для «Убрать фон»");
    job.state = "running";
    job.startedAt = Date.now();
    let r: { png: Uint8Array; width: number; height: number; ms: number };
    try {
      r = await callCanvasWorker("bg-remove", { bytes: stored.buffer, jobId: job.id }, 10 * 60_000);
    } catch (e) {
      const err = e as { status?: number; message?: string };
      throw new CanvasError(err.status && err.status >= 400 ? err.status : 503, err.message || "Не удалось убрать фон");
    }
    job.state = "saving";
    // гонка двух вкладок: результат мог появиться, пока считали
    const ready = await findReady(job.canvasId, key, src.id);
    if (ready) {
      job.result = { ...ready, ms: r.ms };
    } else {
      const png = Buffer.from(r.png);
      const base = (src.name || stored.rec.originalName || "photo").replace(/\.[^.]+$/, "").slice(0, 70) || "photo";
      const saved = await saveUpload({ buffer: png, originalName: `${base}-без-фона.png`, declaredMime: "image/png", userId: user.id, maxBytes: BG_MAX_RESULT_BYTES });
      let previewId: string | null = null;
      try {
        const meta = await makeCanvasPreview(png, "image/png");
        if (meta.preview) {
          const ext = meta.previewMime === "image/webp" ? ".webp" : ".png";
          const p = await saveUpload({ buffer: meta.preview, originalName: `${base}-без-фона-preview${ext}`, declaredMime: meta.previewMime, userId: user.id, maxBytes: BG_MAX_RESULT_BYTES });
          previewId = p.id;
        }
      } catch {
        previewId = null;
      }
      const created = await prisma.canvasAsset
        .create({
          data: {
            fileId: job.canvasId,
            assetKey: key,
            storedFileId: saved.id,
            previewStoredFileId: previewId,
            sha256: saved.sha256,
            mime: "image/png",
            width: r.width,
            height: r.height,
            kind: "image",
            name: `${base}-без-фона.png`.slice(0, 200),
            sourceRef: `bg-remove:${src.id}`,
            createdById: user.id,
          },
        })
        .catch(async (e) => {
          const again = await findReady(job.canvasId, key, src.id);
          if (again) return { id: again.assetId, width: again.width, height: again.height };
          throw e;
        });
      job.result = { assetId: created.id, width: created.width, height: created.height, sourceAssetId: src.id, reused: false, ms: r.ms };
    }
    job.state = "done";
  } catch (e) {
    job.state = "error";
    job.error = e instanceof CanvasError ? { status: e.status, message: e.message } : { status: 500, message: "Не удалось убрать фон" };
    if (!(e instanceof CanvasError)) console.error("[canvas-bg]", e);
  } finally {
    job.finishedAt = Date.now();
  }
}

/** Создать задачу (или вернуть готовый результат / уже идущую задачу этого пользователя по этому фото). */
export async function startBgRemove(user: SessionUser, canvasId: string, assetId: string): Promise<BgJobView> {
  gc();
  await getCanvasFile(canvasId);
  if (typeof assetId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(assetId)) throw new CanvasError(400, "Не выбрано фото");
  const src = await prisma.canvasAsset.findFirst({ where: { id: assetId, fileId: canvasId } });
  if (!src) throw new CanvasError(404, "Фото не найдено");
  if (!bgSourceOk(src)) throw new CanvasError(415, "Фон можно убрать только у фото (JPEG, PNG, WebP, GIF, HEIC)");
  if (src.sourceRef?.startsWith("bg-remove:")) throw new CanvasError(409, "Фон у этого фото уже убран");
  const key = bgResultKey(src.sha256, src.id);
  const ready = await findReady(canvasId, key, src.id);
  const now = Date.now();
  if (ready) {
    const job: BgJob = { id: randomUUID(), canvasId, userId: user.id, sourceAssetId: src.id, state: "done", createdAt: now, finishedAt: now, result: ready };
    store.jobs.set(job.id, job);
    return view(job);
  }
  const mine = [...store.jobs.values()].filter((j) => j.userId === user.id && !j.finishedAt);
  const same = mine.find((j) => j.canvasId === canvasId && j.sourceAssetId === src.id);
  if (same) return bgJobStatus(user, canvasId, same.id);
  if (mine.length >= 2) throw new CanvasError(429, "Дождитесь окончания предыдущей обработки фото");
  const job: BgJob = { id: randomUUID(), canvasId, userId: user.id, sourceAssetId: src.id, state: "queued", createdAt: now };
  store.jobs.set(job.id, job);
  void runJob(job, user, key);
  return view(job);
}

function view(job: BgJob, w?: { state?: string; stage?: string; elapsedMs?: number; avgMs?: number; position?: number }): BgJobView {
  const workerQueued = w?.state === "queued";
  const state: BgJobState = job.state === "running" && workerQueued ? "queued" : job.state;
  const stage = job.state === "running" ? (workerQueued ? "queued" : w?.stage || "decode") : job.state;
  const percent = bgPercent({ state, stage, elapsedMs: w?.elapsedMs, avgMs: w?.avgMs });
  const avg = w?.avgMs ?? 15000;
  const etaMs = state === "done" || state === "error" ? null : state === "queued" ? avg * ((w?.position ?? 0) + 1) : Math.max(0, avg - (w?.elapsedMs ?? 0));
  return {
    jobId: job.id,
    state,
    percent,
    stage: STAGE_LABEL[stage] ?? stage,
    position: workerQueued ? (w?.position ?? 0) : 0,
    etaMs,
    ...(job.result ? { result: job.result } : {}),
    ...(job.error ? { error: job.error.message } : {}),
  };
}

export async function bgJobStatus(user: SessionUser, canvasId: string, jobId: string): Promise<BgJobView> {
  gc();
  const job = store.jobs.get(jobId);
  if (!job || job.canvasId !== canvasId || job.userId !== user.id) throw new CanvasError(404, "Задача не найдена");
  if (job.state !== "running") return view(job);
  const w = await callCanvasWorker<{ state?: string; stage?: string; elapsedMs?: number; avgMs?: number; position?: number }>("bg-status", { jobId: job.id }, 5000).catch(() => undefined);
  return view(job, w);
}
