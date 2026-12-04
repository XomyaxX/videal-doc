/** 2.1b: интеграция @videal-doc/canvas-assets/-fonts в CRM — общий allowlist не расширен, флаги/лимиты из env, шрифты пакета. */
import { test, beforeEach, afterEach } from "node:test";
import { isolateCanvasEnvFlags, restoreCanvasEnvFlags } from "./canvas-test-isolate-env";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import path from "path";
import { sniffMime } from "./files";
import { CANVAS_ACCEPT, CANVAS_MAX_UPLOAD_BYTES, canvasLimits } from "./canvas-assets";
import { families, pdfFonts, ttfFiles } from "@videal-doc/canvas-fonts";

let _canvasEnvSaved: ReturnType<typeof isolateCanvasEnvFlags>;
beforeEach(() => {
  _canvasEnvSaved = isolateCanvasEnvFlags();
});
afterEach(() => {
  restoreCanvasEnvFlags(_canvasEnvSaved);
});

const FX = "/workspace/videal-doc-canvas-2.1-20261110/run/fx/pipe";
const fx = (n: string) => readFileSync(path.join(FX, n));
const has = (() => {
  try {
    readFileSync(path.join(FX, "small.heic"));
    return true;
  } catch {
    return false;
  }
})();

test("флаги по умолчанию: HEIC и SVG вкл., видео выкл.; ранний лимит не меньше фото", () => {
  if (!process.env.CANVAS_ACCEPT_VIDEO) assert.equal(CANVAS_ACCEPT.video, false);
  if (!process.env.CANVAS_ACCEPT_HEIC) assert.equal(CANVAS_ACCEPT.heic, true);
  if (!process.env.CANVAS_ACCEPT_SVG) assert.equal(CANVAS_ACCEPT.svg, true);
  const l = canvasLimits();
  assert.ok(CANVAS_MAX_UPLOAD_BYTES >= l.maxImageBytes);
  assert.ok(!l.imageMimes.some((m) => m.startsWith("video/")));
  assert.ok(!l.accept.includes(".mp4"));
});

test("sniffMime: HEIC/SVG/MP4 распознаются, но без extraMimes не принимаются (документы CRM)", { skip: !has && "нет фикстур fx/pipe" }, () => {
  const heic = fx("small.heic");
  const svg = fx("svg/good-icon.svg");
  const mp4 = fx("clip.mp4");
  assert.equal(sniffMime(heic, "image/heic", "a.heic"), null);
  assert.equal(sniffMime(svg, "image/svg+xml", "a.svg"), null);
  assert.equal(sniffMime(mp4, "video/mp4", "a.mp4"), null);
  assert.equal(sniffMime(heic, "image/heic", "a.heic", { "image/heic": [".heic"] }), "image/heic");
  assert.equal(sniffMime(svg, "image/svg+xml", "a.svg", { "image/svg+xml": [".svg"] }), "image/svg+xml");
  assert.equal(sniffMime(fx("svg/not-svg.html"), "image/svg+xml", "a.svg", { "image/svg+xml": [".svg"] }), null, "HTML под видом SVG");
});

test("шрифты пакета: 6 семейств, TTF есть на диске, PDF-начертания с весами", () => {
  assert.deepEqual([...families()].sort(), ["DejaVu Sans", "Inter", "Montserrat", "PT Sans", "PT Serif", "Roboto"]);
  const files = ttfFiles();
  assert.ok(files.length >= 6);
  for (const f of files) assert.ok(readFileSync(f).length > 1000, f);
  const pf = pdfFonts();
  assert.ok(pf.some((f) => f.family === "Inter" && f.weight === 500), "Inter 500");
  assert.ok(pf.some((f) => f.family === "Inter" && f.weight === 600), "Inter 600");
  assert.ok(pf.every((f) => f.data.byteLength > 1000));
});
