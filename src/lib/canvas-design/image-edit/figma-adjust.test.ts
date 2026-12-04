import { test } from "node:test";
import assert from "node:assert/strict";
import { allocBuffer } from "./buffer";
import { FIGMA_ADJUST_ZERO, applyFigmaAdjustBuffer, figmaAdjustPatch, figmaAdjustPixel, readFigmaAdjust } from "./figma-adjust";

function px(part: Partial<typeof FIGMA_ADJUST_ZERO>) {
  return { ...FIGMA_ADJUST_ZERO, ...part };
}

test("ноль не меняет пиксель и не копирует буфер", () => {
  assert.deepEqual(figmaAdjustPixel(40, 10, 20, 128, FIGMA_ADJUST_ZERO), [40, 10, 20, 128]);
  const src = allocBuffer(1, 1, [40, 40, 40, 255]);
  assert.equal(applyFigmaAdjustBuffer(src, FIGMA_ADJUST_ZERO), src);
});

test("экспозиция, контраст, насыщенность и температура — как в редакторе", () => {
  assert.deepEqual(figmaAdjustPixel(40, 40, 40, 255, px({ exposure: 50 })).slice(0, 3), [80, 80, 80]);
  assert.deepEqual(figmaAdjustPixel(64, 128, 192, 255, px({ contrast: 100 })).slice(0, 3), [0, 128, 255]);
  assert.deepEqual(figmaAdjustPixel(255, 0, 0, 255, px({ saturation: -100 })).slice(0, 3), [54, 54, 54]);
  assert.deepEqual(figmaAdjustPixel(100, 150, 200, 255, px({ temperature: 20 })).slice(0, 3), [120, 150, 180]);
  assert.equal(figmaAdjustPixel(40, 40, 40, 90, px({ exposure: 50 }))[3], 90);
});

test("тонирование плюс красит в пурпур, минус — в зелёный", () => {
  assert.deepEqual(figmaAdjustPixel(100, 150, 200, 255, px({ tint: 20 })).slice(0, 3), [120, 130, 220]);
  assert.deepEqual(figmaAdjustPixel(100, 150, 200, 255, px({ tint: -20 })).slice(0, 3), [80, 170, 180]);
});

test("света трогают светлое, тени — тёмное", () => {
  assert.deepEqual(figmaAdjustPixel(255, 255, 255, 255, px({ highlights: -100 })).slice(0, 3), [0, 0, 0]);
  assert.deepEqual(figmaAdjustPixel(0, 0, 0, 255, px({ highlights: 100 })).slice(0, 3), [0, 0, 0]);
  assert.deepEqual(figmaAdjustPixel(0, 0, 0, 255, px({ shadows: 100 })).slice(0, 3), [255, 255, 255]);
  assert.deepEqual(figmaAdjustPixel(255, 255, 255, 255, px({ shadows: -100 })).slice(0, 3), [255, 255, 255]);
});

test("исходные байты не меняются", () => {
  const src = allocBuffer(1, 1, [40, 40, 40, 255]);
  const out = applyFigmaAdjustBuffer(src, px({ exposure: 50 }));
  assert.equal(src.data[0], 40);
  assert.equal(out.data[0], 80);
  assert.notEqual(out, src);
});

test("чтение зажимает мусор, ноль снимает поле", () => {
  const a = readFigmaAdjust({ exposure: 500, tint: "нет", shadows: -150 });
  assert.equal(a.exposure, 100);
  assert.equal(a.tint, 0);
  assert.equal(a.shadows, -100);
  assert.deepEqual(figmaAdjustPatch(FIGMA_ADJUST_ZERO), { adjustments: undefined });
  assert.equal(figmaAdjustPatch(px({ contrast: 10 })).adjustments?.contrast, 10);
});
