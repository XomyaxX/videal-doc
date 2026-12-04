import { MAX_EDIT_PIXELS, renderImageBuffer } from "./render-result";
import type { ImageBuffer } from "./buffer";
import type { ImageOp } from "./types";

export type RenderOut = { blob: Blob; width: number; height: number; maskRuns: number[] };

type WorkerRes =
  | { id: number; ok: true; blob: Blob; width: number; height: number; maskRuns: number[] }
  | { id: number; ok: false; error: string };

let seq = 0;

/** Прямой вызов new Worker(new URL) — так сборщик выносит файл в worker. */
export function createEditWorker(): Worker | null {
  try {
    return new Worker(new URL("./edit.worker.ts", import.meta.url));
  } catch {
    return null;
  }
}

function callWorker(worker: Worker, blob: Blob, ops: ImageOp[], timeoutMs: number): Promise<RenderOut> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("timeout"));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      worker.removeEventListener("message", onMsg);
      worker.removeEventListener("error", onErr);
    };
    const onErr = () => {
      cleanup();
      reject(new Error("worker"));
    };
    const onMsg = (ev: MessageEvent<WorkerRes>) => {
      const data = ev.data;
      if (!data || data.id !== id) return;
      cleanup();
      if (data.ok) resolve({ blob: data.blob, width: data.width, height: data.height, maskRuns: data.maskRuns });
      else reject(new Error(data.error || "Не удалось посчитать кадр"));
    };
    worker.addEventListener("message", onMsg);
    worker.addEventListener("error", onErr);
    worker.postMessage({ id, blob, ops });
  });
}

function readBitmap(bmp: ImageBitmap): ImageBuffer {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Нет холста");
    ctx.drawImage(bmp, 0, 0);
    const raw = ctx.getImageData(0, 0, bmp.width, bmp.height);
    return { width: bmp.width, height: bmp.height, data: new Uint8ClampedArray(raw.data) };
  }
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Нет холста");
  ctx.drawImage(bmp, 0, 0);
  const raw = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return { width: bmp.width, height: bmp.height, data: new Uint8ClampedArray(raw.data) };
}

async function bufferFromBlob(blob: Blob): Promise<ImageBuffer> {
  const bmp = await createImageBitmap(blob);
  try {
    if (bmp.width * bmp.height > MAX_EDIT_PIXELS) throw new Error("Слишком большой кадр");
    return readBitmap(bmp);
  } finally {
    bmp.close();
  }
}

async function pngFromBuffer(image: ImageBuffer): Promise<Blob> {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Нет холста");
    const id = ctx.createImageData(image.width, image.height);
    id.data.set(image.data);
    ctx.putImageData(id, 0, 0);
    return canvas.convertToBlob({ type: "image/png" });
  }
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Нет холста");
  const id = ctx.createImageData(image.width, image.height);
  id.data.set(image.data);
  ctx.putImageData(id, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  if (!blob) throw new Error("Не удалось собрать PNG");
  return blob;
}

async function renderOnMain(blob: Blob, ops: ImageOp[]): Promise<RenderOut> {
  const src = await bufferFromBlob(blob);
  const rendered = renderImageBuffer(src, ops);
  const png = await pngFromBuffer(rendered.image);
  return { blob: png, width: rendered.width, height: rendered.height, maskRuns: rendered.maskRuns };
}

/**
 * Полный кадр считается в воркере, чтобы холст не замирал.
 * Если воркер не поднялся или не ответил за 2 минуты — тот же расчёт на главном потоке
 * после паузы, чтобы надпись «Сохраняю…» успела отрисоваться.
 */
export async function renderEdited(blob: Blob, ops: ImageOp[]): Promise<RenderOut> {
  const worker = createEditWorker();
  if (worker) {
    try {
      const out = await callWorker(worker, blob, ops, 120_000);
      worker.terminate();
      return out;
    } catch (e) {
      worker.terminate();
      const msg = e instanceof Error ? e.message : "";
      if (msg.includes("Слишком большой")) throw e;
    }
  }
  await new Promise((r) => setTimeout(r, 40));
  return renderOnMain(blob, ops);
}
