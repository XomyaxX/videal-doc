import { test } from "node:test";
import assert from "node:assert/strict";
import { asCorners, clampCorners, konvaCorner, traceFillClip } from "./fill-clip";

test("массив одинаковых радиусов не обнуляется (баг NodeView: typeof radius === 'number' ? radius : 0)", () => {
  assert.equal(konvaCorner([40, 40, 40, 40]), 40);
  assert.equal(konvaCorner(40), 40);
  assert.deepEqual(konvaCorner([40, 10, 40, 10]), [40, 10, 40, 10]);
  assert.deepEqual(asCorners([8, 8, 8, 8]), [8, 8, 8, 8]);
  // прежний код отдавал 0, и ромб/угловой рисовались под 90° при ручках углов
  const old = (radius: number | number[]) => (typeof radius === "number" ? radius : 0);
  assert.equal(old([40, 10, 40, 10]), 0);
  assert.notEqual(konvaCorner([40, 10, 40, 10]), 0);
});

test("нечисловые и короткие значения — нули, отрицательные обрезаются", () => {
  assert.deepEqual(asCorners(undefined), [0, 0, 0, 0]);
  assert.deepEqual(asCorners(null), [0, 0, 0, 0]);
  assert.deepEqual(asCorners([-5, 3, Infinity, 1]), [0, 3, 0, 1]);
  assert.deepEqual(asCorners([1, 2] as unknown as number[]), [0, 0, 0, 0]);
});

test("соседние радиусы не больше стороны", () => {
  assert.deepEqual(clampCorners(100, 40, [30, 30, 30, 30]), [20, 20, 20, 20]);
  assert.deepEqual(clampCorners(10, 10, 100), [5, 5, 5, 5]);
});

test("traceFillClip: эллипс и острый прямоугольник", () => {
  const calls: string[] = [];
  const ctx = {
    beginPath: () => calls.push("begin"),
    moveTo: () => calls.push("move"),
    lineTo: () => calls.push("line"),
    arcTo: () => calls.push("arc"),
    rect: () => calls.push("rect"),
    closePath: () => calls.push("close"),
    ellipse: () => calls.push("ellipse"),
  };
  traceFillClip(ctx, 80, 40, 0);
  assert.deepEqual(calls, ["begin", "rect"]);
  calls.length = 0;
  traceFillClip(ctx, 80, 40, 8, true);
  assert.deepEqual(calls, ["begin", "ellipse"]);
  calls.length = 0;
  traceFillClip(ctx, 80, 40, [10, 4, 10, 4]);
  assert.ok(calls.includes("arc") && calls.includes("close"));
});
