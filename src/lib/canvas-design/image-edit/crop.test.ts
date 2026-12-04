import assert from "node:assert/strict";
import { test } from "node:test";
import { bufferFromPixels, samePixels } from "./buffer";
import { cropBuffer, cropSourcePoint, fitCropRect, normRectToPixels } from "./crop";
import { rotate90 } from "./orient";

test("пропорции обрезки", () => {
  const square = fitCropRect(100, 100, { x: 10, y: 10, w: 40, h: 80 }, "1:1");
  assert.deepEqual(square, { x: 10, y: 30, w: 40, h: 40 });
  const wide = fitCropRect(160, 90, { x: 0, y: 0, w: 160, h: 90 }, "16:9");
  assert.ok(Math.abs(wide.w / wide.h - 16 / 9) < 1e-9);
  assert.ok(wide.x >= 0 && wide.y >= 0 && wide.x + wide.w <= 160 && wide.y + wide.h <= 90);
  const free = fitCropRect(100, 100, { x: 90, y: 90, w: 50, h: 50 }, "free");
  assert.deepEqual(free, { x: 90, y: 90, w: 10, h: 10 });
  const srcAspect = fitCropRect(200, 100, { x: 0, y: 0, w: 50, h: 80 }, "source");
  assert.ok(Math.abs(srcAspect.w / srcAspect.h - 2) < 1e-9);
  assert.deepEqual(normRectToPixels(4, 2, { x: 0.25, y: 0, w: 0.5, h: 1 }), { x: 1, y: 0, w: 2, h: 2 });
});

test("обрезка без поворота копирует пиксели, 90° совпадает с поворотом кадра", () => {
  const src = bufferFromPixels(4, 2, [
    1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255,
    5, 0, 0, 255, 6, 0, 0, 255, 7, 0, 0, 255, 8, 0, 0, 255,
  ]);
  const cut = cropBuffer(src, { x: 1, y: 0, w: 2, h: 2 }, 0);
  assert.deepEqual([...cut.data], [2, 0, 0, 255, 3, 0, 0, 255, 6, 0, 0, 255, 7, 0, 0, 255]);
  const sq = bufferFromPixels(2, 2, [1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255]);
  assert.ok(samePixels(cropBuffer(sq, { x: 0, y: 0, w: 2, h: 2 }, 90), rotate90(sq, 1)));
  const p = cropSourcePoint(0, 0, { x: 0, y: 0, w: 2, h: 2 }, 90);
  assert.ok(Math.abs(p.x - 0.5) < 1e-9);
  assert.ok(Math.abs(p.y - 1.5) < 1e-9);
});
