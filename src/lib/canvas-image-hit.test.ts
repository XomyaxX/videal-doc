import { test } from "node:test";
import assert from "node:assert/strict";
import { mapImageBoxToNode, opaqueAlphaBounds, pointHitsAlpha } from "./canvas-image-hit";

/** 8×8 RGBA: непрозрачный квадрат 3×3 в (2,2), остальное прозрачное. */
function paddedPng() {
  const w = 8;
  const h = 8;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 2; y < 5; y++) {
    for (let x = 2; x < 5; x++) {
      const i = (y * w + x) * 4;
      data[i] = 20;
      data[i + 1] = 20;
      data[i + 2] = 20;
      data[i + 3] = 255;
    }
  }
  return { w, h, data };
}

test("клик по прозрачному полю PNG не попадает в картинку; по непрозрачному — да", () => {
  const { w, h, data } = paddedPng();
  const box = opaqueAlphaBounds(data, w, h);
  assert.deepEqual(box, { x: 2, y: 2, w: 3, h: 3 });
  assert.equal(pointHitsAlpha(data, w, h, 0, 0), false);
  assert.equal(pointHitsAlpha(data, w, h, 1, 4), false);
  assert.equal(pointHitsAlpha(data, w, h, 7, 7), false);
  assert.equal(pointHitsAlpha(data, w, h, 2, 2), true);
  assert.equal(pointHitsAlpha(data, w, h, 4.9, 4.9), true);
  // точка в bbox узла, но в прозрачном поле — не захват
  const node = mapImageBoxToNode(box!, w, h, 80, 80, "fill");
  assert.ok(node.w < 80 && node.h < 80);
  assert.ok(node.x > 0 && node.y > 0);
  assert.equal(pointHitsAlpha(data, w, h, 0.5, 0.5), false);
});

test("полностью непрозрачная картинка: bbox = весь растр (залитые не ломаем)", () => {
  const w = 4;
  const h = 3;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 200;
    data[i + 1] = 0;
    data[i + 2] = 0;
    data[i + 3] = 255;
  }
  assert.deepEqual(opaqueAlphaBounds(data, w, h), { x: 0, y: 0, w: 4, h: 3 });
  assert.equal(pointHitsAlpha(data, w, h, 0, 0), true);
  assert.equal(pointHitsAlpha(data, w, h, 3, 2), true);
});

test("пустой альфа-канал — нет попаданий", () => {
  const data = new Uint8ClampedArray(2 * 2 * 4);
  assert.equal(opaqueAlphaBounds(data, 2, 2), null);
  assert.equal(pointHitsAlpha(data, 2, 2, 1, 1), false);
});

test("mapImageBoxToNode: fill (cover) и fit (contain) переносят bbox в координаты узла", () => {
  const src = { x: 10, y: 0, w: 10, h: 20 };
  // fill: квадрат 20×20, исходник 20×20 — 1:1
  assert.deepEqual(mapImageBoxToNode(src, 20, 20, 20, 20, "fill"), src);
  // fit в шире узле: картинка 10×10 в узле 20×10, k=1, отступ x=5
  assert.deepEqual(mapImageBoxToNode({ x: 0, y: 0, w: 10, h: 10 }, 10, 10, 20, 10, "fit"), { x: 5, y: 0, w: 10, h: 10 });
});
