import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps } from "./apply";
import { bufferFromPixels, samePixels } from "./buffer";
import { ADJUST_ZERO } from "./types";

test("стек: отражение, пустая коррекция, обрезка; исходник не меняется", () => {
  const src = bufferFromPixels(2, 1, [10, 20, 30, 255, 40, 50, 60, 255]);
  const copy = bufferFromPixels(2, 1, [10, 20, 30, 255, 40, 50, 60, 255]);
  const out = applyOps(src, [
    { kind: "flip", axis: "x" },
    ADJUST_ZERO,
    { kind: "crop", x: 0.5, y: 0, w: 0.5, h: 1, rotation: 0, aspect: "free" },
  ]);
  assert.deepEqual([...out.data], [10, 20, 30, 255]);
  assert.ok(samePixels(src, copy));
  assert.equal(src.data, src.data);
  const data = src.data;
  applyOps(src, [{ kind: "rotate", degrees: 90 }, { kind: "flip", axis: "y" }]);
  assert.equal(src.data, data);
  assert.equal(data[0], 10);
});
