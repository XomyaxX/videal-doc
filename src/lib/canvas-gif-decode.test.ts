import assert from "node:assert/strict";
import { test } from "node:test";
import { GIF_MAX_FRAMES, GIF_MAX_PIXELS, closeGifFrames, decodeGifFrames, gifBudget, normalizeGifDelay } from "./canvas-gif-decode";

/** Крошечный 2×2 GIF89a, 2 кадра (красный → зелёный), задержки 80 и 120 мс. */
function twoFrameGif(): ArrayBuffer {
  const b64 = "R0lGODlhAgACAIAAAP8AAAD/ACH/C05FVFNDQVBFMi4wAwEAAAAh+QQICAAAACwAAAAAAgACAAACAoRRACH5BAgMAAAALAAAAAACAAIAAAICjFMAOw==";
  const bytes = Uint8Array.from(Buffer.from(b64, "base64"));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

test("gifBudget: лимит кадров и пикселей", () => {
  assert.equal(gifBudget(10, 10, 2).overLimit, false);
  assert.equal(gifBudget(10, 10, GIF_MAX_FRAMES).overLimit, false);
  assert.equal(gifBudget(10, 10, GIF_MAX_FRAMES + 1).overLimit, true);
  assert.equal(gifBudget(2000, 2000, 2).overLimit, true);
  assert.equal(gifBudget(1, 1, 0).overLimit, true);
  const b = gifBudget(100, 80, 10);
  assert.equal(b.pixels, 100 * 80 * 10);
  assert.ok(b.pixels <= GIF_MAX_PIXELS);
});

test("normalizeGifDelay: 0 и <20 мс → 100 мс", () => {
  assert.equal(normalizeGifDelay(0), 100);
  assert.equal(normalizeGifDelay(10), 100);
  assert.equal(normalizeGifDelay(20), 20);
  assert.equal(normalizeGifDelay(500), 500);
  assert.equal(normalizeGifDelay(undefined), 100);
});

function stubBitmap() {
  return async (source: { data?: Uint8ClampedArray; width?: number; height?: number } | ImageBitmapSource) => {
    const w = (source as { width?: number }).width || 2;
    const h = (source as { height?: number }).height || 2;
    return { width: w, height: h, close() {} } as unknown as ImageBitmap;
  };
}

test("decodeGifFrames: gifuct, 2 кадра, не сверх лимита", async () => {
  const r = await decodeGifFrames(twoFrameGif(), { preferGifuct: true, createBitmap: stubBitmap() });
  if (!r.ok) {
    // если собранный вручную GIF окажется битым — это падение теста, чинить фикстуру
    assert.fail(`decode failed: ${r.reason} ${r.message || ""}`);
  }
  assert.equal(r.width, 2);
  assert.equal(r.height, 2);
  assert.equal(r.frames.length, 2);
  assert.equal(r.frames[0].delayMs, 80);
  assert.equal(r.frames[1].delayMs, 120);
  closeGifFrames(r.frames);
});
