import assert from "node:assert/strict";
import { test } from "node:test";
import { bufferFromPixels, samePixels } from "./buffer";
import { adjustBuffer, adjustPixel, boxBlur, hslToRgb, rgbToHsl, sharpen } from "./color";
import { ADJUST_ZERO, type AdjustOp } from "./types";

function px(part: Partial<AdjustOp>): AdjustOp {
  return { ...ADJUST_ZERO, ...part };
}

test("коррекция: известные пиксели", () => {
  assert.deepEqual(adjustPixel(128, 40, 10, 200, ADJUST_ZERO), [128, 40, 10, 200]);
  assert.deepEqual(adjustPixel(0, 0, 0, 255, px({ brightness: 100 })).slice(0, 3), [255, 255, 255]);
  assert.equal(adjustPixel(10, 10, 10, 255, px({ brightness: 0 }))[3], 255);
  assert.deepEqual(adjustPixel(192, 128, 64, 255, px({ contrast: 100 })).slice(0, 3), [255, 128, 0]);
  assert.deepEqual(adjustPixel(40, 40, 40, 255, px({ exposure: 50 })).slice(0, 3), [80, 80, 80]);
  assert.deepEqual(adjustPixel(40, 40, 40, 128, px({ exposure: -50 })).slice(0, 3), [20, 20, 20]);
  assert.equal(adjustPixel(40, 40, 40, 128, px({ exposure: 50 }))[3], 128);
  assert.deepEqual(adjustPixel(100, 150, 200, 255, px({ temperature: 20 })).slice(0, 3), [120, 150, 180]);
  assert.deepEqual(adjustPixel(255, 0, 0, 255, px({ saturation: -100 })).slice(0, 3), [54, 54, 54]);
  assert.deepEqual(adjustPixel(255, 0, 0, 255, px({ hue: 120 })).slice(0, 3), [0, 255, 0]);
  assert.deepEqual(adjustPixel(255, 0, 0, 255, px({ hue: -120 })).slice(0, 3), [0, 0, 255]);
  const red = rgbToHsl(255, 0, 0);
  assert.equal(red.h, 0);
  assert.deepEqual(hslToRgb(120, 1, 0.5), [0, 255, 0]);
});

test("размытие 3×1 радиусом 1 и резкость известного ряда", () => {
  const row = bufferFromPixels(3, 1, [0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 255]);
  const blur = boxBlur(row, 1);
  assert.deepEqual([...blur.data], [85, 0, 0, 255, 85, 0, 0, 255, 85, 0, 0, 255]);
  const spike = bufferFromPixels(3, 1, [100, 0, 0, 255, 140, 0, 0, 255, 100, 0, 0, 255]);
  const sharp = sharpen(spike, 1, 1);
  assert.deepEqual([...sharp.data], [87, 0, 0, 255, 167, 0, 0, 255, 87, 0, 0, 255]);
  const via = adjustBuffer(spike, px({ sharpness: 100 }));
  assert.ok(samePixels(via, sharp));
  const soft = adjustBuffer(row, px({ blur: 100 }));
  assert.ok(samePixels(soft, blur));
});

test("нулевая коррекция не меняет кадр и не пишет в исходник", () => {
  const src = bufferFromPixels(1, 1, [7, 8, 9, 255]);
  const before = src.data[0];
  const out = adjustBuffer(src, ADJUST_ZERO);
  out.data[0] = 1;
  assert.equal(src.data[0], before);
  assert.equal(out.width, 1);
});
