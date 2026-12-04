import { test } from "node:test";
import assert from "node:assert/strict";
import { bgPercent, bgResultKey, bgSourceOk, BG_MODEL_TAG } from "./canvas-bg-remove";

test("ключ результата детерминирован и проходит isAssetKey", () => {
  const a = bgResultKey("ab".repeat(32), "x");
  assert.equal(a, bgResultKey("ab".repeat(32), "y"));
  assert.notEqual(a, bgResultKey("cd".repeat(32), "x"));
  assert.match(a, /^[A-Za-z0-9_-]{8,128}$/);
  assert.ok(BG_MODEL_TAG.length > 3);
});

test("источник: только фото", () => {
  assert.equal(bgSourceOk({ kind: "image", mime: "image/jpeg" }), true);
  assert.equal(bgSourceOk({ kind: "gif", mime: "image/gif" }), true);
  assert.equal(bgSourceOk({ kind: null, mime: "image/png" }), true);
  assert.equal(bgSourceOk({ kind: "video", mime: "video/mp4" }), false);
  assert.equal(bgSourceOk({ kind: "svg", mime: "image/svg+xml" }), false);
});

test("процент растёт по этапам и не превышает 100", () => {
  const q = bgPercent({ state: "queued" });
  const d = bgPercent({ state: "running", stage: "decode", elapsedMs: 100, avgMs: 10000 });
  const i1 = bgPercent({ state: "running", stage: "infer", elapsedMs: 2000, avgMs: 10000 });
  const i2 = bgPercent({ state: "running", stage: "infer", elapsedMs: 9000, avgMs: 10000 });
  const i3 = bgPercent({ state: "running", stage: "infer", elapsedMs: 90000, avgMs: 10000 });
  const c = bgPercent({ state: "running", stage: "compose" });
  const s = bgPercent({ state: "saving" });
  assert.ok(q < d && d < i1 && i1 < i2 && i2 <= i3 && i3 <= c && c < s && s < 100);
  assert.equal(bgPercent({ state: "done" }), 100);
});
