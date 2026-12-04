import { CanvasError } from "./canvas";
import { CANVAS_CHUNK_BYTES } from "./canvas-media";
import { adoptUpload, finishUpload, receiveChunk, type AssembledUpload } from "./big-upload";

/**
 * Большие файлы Холста (до 5 ГБ, решение владельца 12.11): куски ≤ CANVAS_CHUNK_BYTES (16 МБ) по порядку,
 * дописываются потоком в FILE_ROOT/tmp-canvas/<user>-<uploadId>/data.bin (/srv), sha256 по ходу, rename без копии.
 * Сам механизм — общий для CRM (big-upload.ts); здесь — обёртка с ошибками CanvasError.
 */
export const CANVAS_SINGLE_MAX_BYTES = 32 * 1024 * 1024; // одиночный POST (без кусков) — не больше; иначе 413 «частями»
/** До этого размера файл обрабатывается как раньше целиком в памяти (воркер HEIC/SVG, sharp из буфера). */
export const CANVAS_INMEM_MAX_BYTES = Math.round(Math.max(1, Number(process.env.CANVAS_INMEM_MAX_MB || 64) || 64) * 1024 * 1024);
void CANVAS_CHUNK_BYTES;

const mkErr = (s: number, m: string) => new CanvasError(s, m);
export type { AssembledUpload };

/** Принять кусок. Возвращает null, пока файл не собран; на последнем куске — путь к готовому файлу (временный каталог убирает finishUpload). */
export async function receiveCanvasChunk(userId: string, form: FormData, maxBytes: number, tooBig: string): Promise<AssembledUpload | null> {
  return receiveChunk({ userId, form, maxBytes, tooBig, subdir: "tmp-canvas", mkErr });
}

export async function finishCanvasUpload(u: AssembledUpload | null) {
  return finishUpload(u);
}

/** Готовый файл → StoredFile: тип по магическим байтам (как files.ts), файл переносится rename-ом. */
export async function adoptCanvasUpload(
  u: AssembledUpload,
  opts: { originalName: string; userId: string; extraMimes?: Record<string, string[]>; mime?: string },
) {
  return adoptUpload(u, { ...opts, mkErr });
}

/** Размер для Int-колонок (StoredFile.size, CanvasCommentAttachment.size): не больше 2^31−1. */
export { DB_INT_MAX, dbSize } from "./big-upload";
