/** Типы фото холста: единый список (canvas-media), GIF по магическим байтам только для холста, кадр-превью PNG, лимит 25 МБ. */
import { test, beforeEach, afterEach } from "node:test";
import { isolateCanvasEnvFlags, restoreCanvasEnvFlags } from "./canvas-test-isolate-env";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  CANVAS_IMAGE_ACCEPT,
  CANVAS_IMAGE_LABEL,
  CANVAS_IMAGE_MIMES,
  DEFAULT_CANVAS_MAX_IMAGE_MB,
  formatMb,
  isCanvasImageFile,
  isCanvasImageMime,
  parseMaxImageMb,
} from "./canvas-media";
import { sniffMime } from "./files";
import { CANVAS_MAX_IMAGE_BYTES, canvasLimits, makeCanvasPreview } from "./canvas-assets";

let _canvasEnvSaved: ReturnType<typeof isolateCanvasEnvFlags>;
beforeEach(() => {
  _canvasEnvSaved = isolateCanvasEnvFlags();
});
afterEach(() => {
  restoreCanvasEnvFlags(_canvasEnvSaved);
});

const GIF_EXTRA = { "image/gif": [".gif"] };

async function gif(frames: string[], w = 40, h = 30) {
  const imgs = await Promise.all(frames.map((c) => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer()));
  return frames.length > 1 ? sharp(imgs, { join: { animated: true } }).gif().toBuffer() : sharp(imgs[0]).gif().toBuffer();
}

test("единый список типов: JPEG/PNG/WebP/GIF, accept и подпись из него", () => {
  assert.deepEqual([...CANVAS_IMAGE_MIMES], ["image/jpeg", "image/png", "image/webp", "image/gif"]);
  for (const m of CANVAS_IMAGE_MIMES) assert.ok(CANVAS_IMAGE_ACCEPT.split(",").includes(m), m);
  for (const e of [".jpg", ".jpeg", ".png", ".webp", ".gif"]) assert.ok(CANVAS_IMAGE_ACCEPT.split(",").includes(e), e);
  assert.equal(CANVAS_IMAGE_LABEL, "JPEG, PNG, WebP или GIF");
  assert.ok(isCanvasImageMime("image/gif") && isCanvasImageMime("IMAGE/PNG; charset=binary"));
  assert.ok(!isCanvasImageMime("image/svg+xml") && !isCanvasImageMime("image/bmp") && !isCanvasImageMime(""));
  assert.ok(isCanvasImageFile({ type: "", name: "Кадр.GIF" }) && !isCanvasImageFile({ type: "", name: "a.heic" }));
  // 2.1b: список для UI = список сервера (acceptList пакета canvas-assets): база + HEIC и SVG по умолчанию, видео — флагом.
  const l = canvasLimits();
  assert.deepEqual(l.imageMimes, [...CANVAS_IMAGE_MIMES, "image/heic", "image/heif", "image/svg+xml"]);
  for (const m of CANVAS_IMAGE_MIMES) assert.ok(l.accept.split(",").includes(m), m);
  assert.ok(l.accept.split(",").includes(".heic") && !l.accept.split(",").includes(".mp4"));
  assert.equal(l.label, "JPEG, PNG, WebP, GIF, HEIC и SVG");
  assert.equal(l.maxImageBytes, CANVAS_MAX_IMAGE_BYTES);
  assert.equal(l.heic?.maxBytes, CANVAS_MAX_IMAGE_BYTES);
  assert.equal(l.video?.enabled, false);
});

test("лимит CANVAS_MAX_IMAGE_MB: умолчание 25, мусор → 25, дробные МБ", () => {
  assert.equal(DEFAULT_CANVAS_MAX_IMAGE_MB, 25);
  assert.equal(parseMaxImageMb(undefined), 25);
  assert.equal(parseMaxImageMb(""), 25);
  assert.equal(parseMaxImageMb("abc"), 25);
  assert.equal(parseMaxImageMb("0"), 25);
  assert.equal(parseMaxImageMb("-3"), 25);
  assert.equal(parseMaxImageMb("15"), 15);
  assert.equal(parseMaxImageMb("2.5"), 2.5);
  if (!process.env.CANVAS_MAX_IMAGE_MB) assert.equal(CANVAS_MAX_IMAGE_BYTES, 25 * 1024 * 1024);
  assert.equal(formatMb(25 * 1024 * 1024), "25 МБ");
  assert.equal(formatMb(2.5 * 1024 * 1024), "2.5 МБ");
});

test("sniffMime: GIF только по магическим байтам и только с extraMimes (общий allowlist не расширен)", async () => {
  const g = await gif(["#ff0000"]);
  assert.equal(sniffMime(g, "image/gif", "a.gif"), null, "без extraMimes GIF не принимается (документы, Data и т.п.)");
  assert.equal(sniffMime(g, "image/gif", "a.gif", GIF_EXTRA), "image/gif");
  assert.equal(sniffMime(g, "", "без-расширения", GIF_EXTRA), "image/gif");
  assert.equal(sniffMime(g, "image/png", "a.png", GIF_EXTRA), "image/gif", "содержимое важнее имени");
  assert.equal(sniffMime(Buffer.from("not a gif at all"), "image/gif", "a.gif", GIF_EXTRA), null, "заявленный MIME без магии — отказ");
  assert.equal(sniffMime(g, "image/png", "a.png"), null, "GIF под видом PNG больше не проходит как PNG");
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#000" } }).png().toBuffer();
  assert.equal(sniffMime(png, "image/png", "a.png"), "image/png", "PNG как раньше");
});

test("GIF → на холст первый кадр PNG (анимированный и статичный), размеры кадра", async () => {
  const anim = await gif(["#ff0000", "#00ff00", "#0000ff"], 40, 30);
  const meta = await sharp(anim).metadata();
  assert.equal(meta.pages, 3);
  const r = await makeCanvasPreview(anim, "image/gif");
  assert.equal(r.previewMime, "image/png");
  assert.ok(r.preview && r.preview.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
  assert.deepEqual([r.width, r.height], [40, 30], "высота = высота кадра, не всей ленты");
  const pm = await sharp(r.preview!).metadata();
  assert.deepEqual([pm.width, pm.height, pm.pages ?? 1], [40, 30, 1]);
  const { data } = await sharp(r.preview!).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 200 && data[1] < 50 && data[2] < 50, "первый кадр — красный");
  const still = await makeCanvasPreview(await gif(["#123456"], 10, 10), "image/gif");
  assert.equal(still.previewMime, "image/png");
  assert.ok(still.preview);
});

test("JPEG/PNG мелкие — без превью, как раньше", async () => {
  const png = await sharp({ create: { width: 20, height: 10, channels: 4, background: "#00000000" } }).png().toBuffer();
  const r = await makeCanvasPreview(png, "image/png");
  assert.equal(r.preview, null);
  assert.deepEqual([r.width, r.height], [20, 10]);
});
