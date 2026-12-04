/**
 * Декод анимированного GIF на клиенте.
 * Сначала ImageDecoder (Chromium), иначе gifuct-js. Первый кадр — постер (его же кладёт сервер).
 * Сверх лимита кадров/пикселей декод не делается: холст показывает статичный постер.
 */
export const GIF_MAX_FRAMES = 80;
export const GIF_MAX_PIXELS = 4_000_000;

export type GifBudget = {
  width: number;
  height: number;
  frames: number;
  pixels: number;
  overLimit: boolean;
};

export function gifBudget(width: number, height: number, frames: number): GifBudget {
  const w = Math.max(0, Math.floor(width) || 0);
  const h = Math.max(0, Math.floor(height) || 0);
  const n = Math.max(0, Math.floor(frames) || 0);
  const pixels = w * h * n;
  return {
    width: w,
    height: h,
    frames: n,
    pixels,
    overLimit: n < 1 || w < 1 || h < 1 || n > GIF_MAX_FRAMES || pixels > GIF_MAX_PIXELS,
  };
}

export type GifDecodedFrame = { delayMs: number; bitmap: ImageBitmap };
export type GifDecoded = { width: number; height: number; frames: GifDecodedFrame[] };
export type GifDecodeFail = { ok: false; reason: "over-limit" | "decode"; budget?: GifBudget; message?: string };
export type GifDecodeOk = { ok: true } & GifDecoded;
export type GifDecodeResult = GifDecodeOk | GifDecodeFail;

export type GifBitmapLike = Pick<ImageBitmap, "width" | "height" | "close">;
export type CreateGifBitmap = (source: ImageBitmapSource | { data: Uint8ClampedArray; width: number; height: number }) => Promise<ImageBitmap>;

const MIN_DELAY_MS = 20;
const DEFAULT_DELAY_MS = 100;

export function normalizeGifDelay(rawMs: number | undefined | null): number {
  const n = Number(rawMs);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_DELAY_MS;
  // В GIF задержка 0 или <20 мс исторически крутится как ~100 мс (браузеры).
  if (n < MIN_DELAY_MS) return DEFAULT_DELAY_MS;
  return Math.min(n, 30_000);
}

type DecoderTrack = { frameCount?: number; frameDuration?: number };
type DecoderLike = {
  tracks: { ready: Promise<unknown>; selectedTrack?: DecoderTrack };
  decode: (opts: { frameIndex: number }) => Promise<{ image: { codedWidth?: number; codedHeight?: number; displayWidth?: number; displayHeight?: number; close?: () => void; duration?: number }; duration?: number }>;
  close?: () => void;
};

function ctorImageDecoder(): (new (init: { data: BufferSource; type: string }) => DecoderLike) | null {
  if (typeof globalThis === "undefined") return null;
  const C = (globalThis as { ImageDecoder?: new (init: { data: BufferSource; type: string }) => DecoderLike }).ImageDecoder;
  return C ?? null;
}

async function defaultCreateBitmap(source: ImageBitmapSource | { data: Uint8ClampedArray; width: number; height: number }): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== "function") {
    throw new Error("createImageBitmap недоступен");
  }
  if (source && typeof source === "object" && "data" in source && "width" in source) {
    const img = new ImageData(new Uint8ClampedArray(source.data), source.width, source.height);
    return createImageBitmap(img);
  }
  return createImageBitmap(source as ImageBitmapSource);
}

async function viaImageDecoder(
  data: ArrayBuffer,
  createBitmap: CreateGifBitmap,
  Decoder: new (init: { data: BufferSource; type: string }) => DecoderLike,
): Promise<GifDecodeResult> {
  let dec: DecoderLike | null = null;
  try {
    dec = new Decoder({ data, type: "image/gif" });
    await dec.tracks.ready;
    const track = dec.tracks.selectedTrack;
    const count = track?.frameCount ?? 0;
    // ширину узнаем из первого кадра
    if (count < 1) return { ok: false, reason: "decode", message: "GIF без кадров" };
    const first = await dec.decode({ frameIndex: 0 });
    const image0 = first.image;
    const width = image0.displayWidth || image0.codedWidth || 0;
    const height = image0.displayHeight || image0.codedHeight || 0;
    const budget = gifBudget(width, height, count);
    if (budget.overLimit) {
      try { image0.close?.(); } catch { /* ignore */ }
      dec.close?.();
      return { ok: false, reason: "over-limit", budget };
    }
    const frames: GifDecodedFrame[] = [];
    const delay0 = normalizeGifDelay((first.duration ?? image0.duration ?? track?.frameDuration ?? 0) / 1000);
    frames.push({ delayMs: delay0, bitmap: await createBitmap(image0 as unknown as ImageBitmapSource) });
    try { image0.close?.(); } catch { /* ignore */ }
    for (let i = 1; i < count; i++) {
      const { image, duration } = await dec.decode({ frameIndex: i });
      const delayMs = normalizeGifDelay((duration ?? image.duration ?? track?.frameDuration ?? 0) / 1000);
      frames.push({ delayMs, bitmap: await createBitmap(image as unknown as ImageBitmapSource) });
      try { image.close?.(); } catch { /* ignore */ }
    }
    dec.close?.();
    return { ok: true, width, height, frames };
  } catch (e) {
    try { dec?.close?.(); } catch { /* ignore */ }
    return { ok: false, reason: "decode", message: (e as Error).message };
  }
}

type GifuctFrame = {
  delay?: number;
  dims: { left: number; top: number; width: number; height: number };
  disposalType?: number;
  patch: Uint8ClampedArray | Uint8Array;
};

async function viaGifuct(data: ArrayBuffer, createBitmap: CreateGifBitmap): Promise<GifDecodeResult> {
  const mod = await import("gifuct-js");
  const parseGIF = (mod as { parseGIF: (b: ArrayBuffer) => unknown }).parseGIF;
  const decompressFrames = (mod as { decompressFrames: (g: unknown, buildPatch: boolean) => GifuctFrame[] }).decompressFrames;
  const parsed = parseGIF(data);
  const raw = decompressFrames(parsed, true);
  const g = parsed as { lsd?: { width?: number; height?: number } };
  const width = g.lsd?.width || raw[0]?.dims.width || 0;
  const height = g.lsd?.height || raw[0]?.dims.height || 0;
  const budget = gifBudget(width, height, raw.length);
  if (budget.overLimit) return { ok: false, reason: "over-limit", budget };
  if (!raw.length || !width || !height) return { ok: false, reason: "decode", message: "GIF без кадров" };

  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : null;
  // Node tests могут передать createBitmap, который рисует из ImageData; композитинг делаем в ImageData.
  const buf = new Uint8ClampedArray(width * height * 4);
  const prev = new Uint8ClampedArray(width * height * 4);
  const frames: GifDecodedFrame[] = [];
  let lastDisposal = 0;
  let lastDims = { left: 0, top: 0, width: 0, height: 0 };

  for (const f of raw) {
    if (lastDisposal === 2) {
      // restore background — очищаем прямоугольник предыдущего кадра
      const { left, top, width: fw, height: fh } = lastDims;
      for (let y = top; y < top + fh; y++) {
        for (let x = left; x < left + fw; x++) {
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          const i = (y * width + x) * 4;
          buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0;
        }
      }
    } else if (lastDisposal === 3) {
      buf.set(prev);
    }
    if (f.disposalType === 3) prev.set(buf);
    const { left, top, width: fw, height: fh } = f.dims;
    const patch = f.patch;
    for (let py = 0; py < fh; py++) {
      for (let px = 0; px < fw; px++) {
        const si = (py * fw + px) * 4;
        if (patch[si + 3] === 0) continue;
        const x = left + px;
        const y = top + py;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const di = (y * width + x) * 4;
        buf[di] = patch[si];
        buf[di + 1] = patch[si + 1];
        buf[di + 2] = patch[si + 2];
        buf[di + 3] = patch[si + 3];
      }
    }
    const copy = new Uint8ClampedArray(buf);
    // gifuct-js: delay уже в миллисекундах (gce.delay * 10)
    const delayMs = normalizeGifDelay(typeof f.delay === "number" ? f.delay : DEFAULT_DELAY_MS);
    frames.push({ delayMs, bitmap: await createBitmap({ data: copy, width, height }) });
    lastDisposal = f.disposalType ?? 0;
    lastDims = { left, top, width: fw, height: fh };
  }
  void canvas;
  return { ok: true, width, height, frames };
}

export async function decodeGifFrames(
  data: ArrayBuffer,
  opts?: { createBitmap?: CreateGifBitmap; preferGifuct?: boolean },
): Promise<GifDecodeResult> {
  const createBitmap = opts?.createBitmap ?? defaultCreateBitmap;
  const Decoder = opts?.preferGifuct ? null : ctorImageDecoder();
  if (Decoder) {
    const r = await viaImageDecoder(data, createBitmap, Decoder);
    if (r.ok || r.reason === "over-limit") return r;
    // сломанный ImageDecoder — пробуем gifuct
  }
  try {
    return await viaGifuct(data, createBitmap);
  } catch (e) {
    return { ok: false, reason: "decode", message: (e as Error).message };
  }
}

export function closeGifFrames(frames: { bitmap?: { close?: () => void } }[] | null | undefined) {
  if (!frames) return;
  for (const f of frames) {
    try { f.bitmap?.close?.(); } catch { /* ignore */ }
  }
}
