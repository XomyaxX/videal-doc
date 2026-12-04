/**
 * Холст на 51: CRM остаётся на Node 20, а всё, что требует Node ≥22 (jsdom 31 → undici с zstd), работает в сайдкаре
 * videal-canvas-ws на Node 24: конвейер HEIC/SVG/видео (@videal-doc/canvas-assets), экспорт PNG/SVG/PDF и импорт PDF
 * (@videal-doc/canvas-export-import/node). Здесь — клиент «воркера» сайдкара: HTTP 127.0.0.1:1237, только loopback,
 * заголовок X-Canvas-Internal = CANVAS_WS_SECRET. Байты передаются в JSON как { $b64 }.
 */
const DEFAULT_URL = "http://127.0.0.1:1237";

export function canvasWorkerUrl() {
  return (process.env.CANVAS_WORKER_URL || DEFAULT_URL).replace(/\/+$/, "");
}

type B64 = { $b64: string };
function isB64(v: unknown): v is B64 {
  return !!v && typeof v === "object" && typeof (v as B64).$b64 === "string" && Object.keys(v as object).length === 1;
}

/** Uint8Array/Buffer → { $b64 } (рекурсивно). */
export function packBytes(v: unknown): unknown {
  if (v instanceof Uint8Array) return { $b64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64") };
  if (Array.isArray(v)) return v.map(packBytes);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (x !== undefined) out[k] = packBytes(x);
    return out;
  }
  return v;
}

/** { $b64 } → Uint8Array (рекурсивно). */
export function unpackBytes(v: unknown): unknown {
  if (isB64(v)) {
    const b = Buffer.from(v.$b64, "base64");
    return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  }
  if (Array.isArray(v)) return v.map(unpackBytes);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = unpackBytes(x);
    return out;
  }
  return v;
}

/** Ошибка воркера с теми же name/code/status/details, что у исходной (isAssetError и mapExportError сверяют по ним). */
export function workerError(e: { name?: string; message?: string; [k: string]: unknown }): Error {
  const err = new Error(String(e.message || "Ошибка обработки Холста")) as Error & Record<string, unknown>;
  for (const [k, v] of Object.entries(e)) if (k !== "message" && k !== "stack") err[k] = v;
  if (e.name) err.name = String(e.name);
  return err;
}

export async function callCanvasWorker<T>(op: string, payload: unknown, timeoutMs = 120_000): Promise<T> {
  const secret = process.env.CANVAS_WS_SECRET || "";
  let res: Response;
  try {
    res = await fetch(`${canvasWorkerUrl()}/worker/${op}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-canvas-internal": secret },
      body: JSON.stringify(packBytes(payload)),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    console.error(`[canvas] воркер сайдкара недоступен (${op}):`, (e as Error).message);
    throw workerError({ name: "AssetError", code: "WORKER_UNAVAILABLE", status: 503, message: "Обработка файлов Холста сейчас недоступна, попробуйте позже" });
  }
  let body: { ok?: boolean; result?: unknown; error?: Record<string, unknown> };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    throw workerError({ name: "AssetError", code: "WORKER_UNAVAILABLE", status: 503, message: `Воркер Холста ответил ${res.status}` });
  }
  if (!res.ok || !body.ok) throw workerError(body.error || { message: `Воркер Холста ответил ${res.status}` });
  return unpackBytes(body.result) as T;
}

/** Все assetId, на которые ссылается сцена (n.assetId, fills[].assetId и т. п. — любой ключ assetId). */
export function collectAssetIds(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) collectAssetIds(x, out);
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === "assetId" && typeof x === "string" && x) out.add(x);
      else collectAssetIds(x, out);
    }
  }
  return out;
}
