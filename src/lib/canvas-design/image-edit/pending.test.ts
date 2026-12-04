import { test } from "node:test";
import assert from "node:assert/strict";
import { opsWithPending } from "./pending";
import { ADJUST_ZERO, type ImageOp } from "./types";

const crop: ImageOp = { kind: "crop", x: 0, y: 0, w: 0.5, h: 0.5, rotation: 0, aspect: "1:1" } as ImageOp;
const rot: ImageOp = { kind: "rotate", degrees: 90 };

test("QA P1-5: незаписанная коррекция не теряется при обрезке", () => {
  const adj = { ...ADJUST_ZERO, brightness: 60, saturation: -100 } as ImageOp;
  const after = opsWithPending([], adj, crop);
  assert.deepEqual(after.map((o) => o.kind), ["adjust", "crop"]);
  const done = opsWithPending(after, null, rot);
  assert.deepEqual(done.map((o) => o.kind), ["adjust", "crop", "rotate"]);
  assert.equal((done[0] as { brightness: number }).brightness, 60);
});

test("переход к другому инструменту записывает черновик шагом (op = null)", () => {
  const adj = { ...ADJUST_ZERO, saturation: -100 } as ImageOp;
  assert.deepEqual(opsWithPending([rot], adj, null).map((o) => o.kind), ["rotate", "adjust"]);
});

test("нулевой черновик и запись того же черновика не дублируют шаг", () => {
  assert.equal(opsWithPending([], { ...ADJUST_ZERO } as ImageOp, crop).length, 1);
  const adj = { ...ADJUST_ZERO, contrast: 10 } as ImageOp;
  assert.equal(opsWithPending([], adj, adj).length, 1);
  const brush = { kind: "brush", mode: "paint", size: 0.1, hardness: 1, opacity: 1, points: [{ x: 0, y: 0 }] } as ImageOp;
  assert.deepEqual(opsWithPending([], brush, crop).map((o) => o.kind), ["crop"]);
  assert.deepEqual(opsWithPending([], { kind: "scale", sx: 1.5, sy: 1 } as ImageOp, crop).map((o) => o.kind), ["scale", "crop"]);
});

test("QA P2-16: размер кисти показывается в px: 8% на кадре 600×400 — ⌀64 px", async () => {
  const { brushPx } = await import("./pending");
  assert.equal(brushPx(8, 600, 400), 64);
  assert.equal(brushPx(40, 600, 400), 320);
  assert.equal(brushPx(1, 10, 10), 1);
});
