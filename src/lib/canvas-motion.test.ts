import { test } from "node:test";
import assert from "node:assert/strict";
import { CV_MOTION, cvEase, lerpView, reducedMotion } from "./canvas-motion";

test("длительности в коридоре 120–240 мс", () => {
  for (const v of Object.values(CV_MOTION)) assert.ok(v >= 120 && v <= 240, String(v));
});

test("кривая: 0→0, 1→1, монотонна, без перелёта", () => {
  assert.equal(cvEase(0), 0);
  assert.equal(cvEase(1), 1);
  assert.equal(cvEase(-1), 0);
  assert.equal(cvEase(2), 1);
  let prev = 0;
  for (let i = 1; i <= 20; i++) {
    const v = cvEase(i / 20);
    assert.ok(v >= prev && v <= 1);
    prev = v;
  }
});

test("lerpView: концы точные, масштаб геометрический, центр едет по прямой", () => {
  const a = { x: 0, y: 0, scale: 1 };
  const b = { x: -300, y: -200, scale: 4 };
  const scr = { w: 800, h: 600 };
  assert.deepEqual(lerpView(a, b, 0, scr), a);
  assert.deepEqual(lerpView(a, b, 1, scr), b);
  const m = lerpView(a, b, 0.5, scr);
  assert.ok(m.scale > 1 && m.scale < 4);
  const k = cvEase(0.5);
  assert.ok(Math.abs(m.scale - Math.pow(4, k)) < 1e-9);
  const center = (v: typeof a) => ({ x: (400 - v.x) / v.scale, y: (300 - v.y) / v.scale });
  const ca = center(a), cb = center(b), cm = center(m);
  assert.ok(Math.abs(cm.x - (ca.x + (cb.x - ca.x) * k)) < 1e-9);
  assert.ok(Math.abs(cm.y - (ca.y + (cb.y - ca.y) * k)) < 1e-9);
});

test("без window (SSR/тесты) анимации считаются выключенными", () => {
  assert.equal(reducedMotion(), true);
});
