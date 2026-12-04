import assert from "node:assert/strict";
import { test } from "node:test";
import { allocBuffer, bufferFromPixels } from "./buffer";
import { downscaleAverage, previewSize } from "./preview";

test("превью 6000×4000 умещается в 1600 по длинной стороне", () => {
  const p = previewSize(6000, 4000);
  assert.equal(p.width, 1600);
  assert.equal(p.height, 1067);
  assert.ok(p.scale < 1);
  assert.equal(previewSize(800, 600).scale, 1);
  assert.equal(previewSize(800, 600).width, 800);
});

test("уменьшение усредняет блок", () => {
  const solid = allocBuffer(2, 2, [10, 20, 30, 255]);
  const one = downscaleAverage(solid, 1, 1);
  assert.deepEqual([...one.data], [10, 20, 30, 255]);
  const row = bufferFromPixels(2, 1, [0, 0, 0, 255, 255, 0, 0, 255]);
  const avg = downscaleAverage(row, 1, 1);
  assert.equal(avg.data[0], 128);
  assert.equal(avg.data[3], 255);
});
