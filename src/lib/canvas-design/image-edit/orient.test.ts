import assert from "node:assert/strict";
import { test } from "node:test";
import { allocBuffer, bufferFromPixels } from "./buffer";
import { flipBuffer, rotate90, rotateBuffer } from "./orient";

test("отражение и поворот на 90° переставляют пиксели", () => {
  const src = bufferFromPixels(2, 2, [1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255]);
  const cw = rotate90(src, 1);
  assert.equal(cw.width, 2);
  assert.deepEqual([...cw.data], [3, 0, 0, 255, 1, 0, 0, 255, 4, 0, 0, 255, 2, 0, 0, 255]);
  assert.deepEqual([...rotateBuffer(src, 90).data], [...cw.data]);
  assert.deepEqual([...rotateBuffer(src, -90).data], [...rotate90(src, 3).data]);
  assert.deepEqual([...flipBuffer(src, "x").data], [2, 0, 0, 255, 1, 0, 0, 255, 4, 0, 0, 255, 3, 0, 0, 255]);
  assert.deepEqual([...flipBuffer(src, "y").data], [3, 0, 0, 255, 4, 0, 0, 255, 1, 0, 0, 255, 2, 0, 0, 255]);
  const solid = allocBuffer(2, 2, [9, 8, 7, 255]);
  const turned = rotateBuffer(solid, 45);
  assert.ok(turned.width >= 2 && turned.height >= 2);
  let found = false;
  for (let i = 0; i < turned.data.length; i += 4) {
    if (turned.data[i] === 9 && turned.data[i + 3] > 200) found = true;
  }
  assert.equal(found, true);
});
