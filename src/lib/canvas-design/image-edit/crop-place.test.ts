import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cropCorner,
  defaultCropPlace,
  moveCropPlace,
  normRotation,
  placeWithAspect,
  pointerRotationDelta,
  readCropPlace,
  rotateCropPlace,
  scaleCropCorner,
  sourceWindowToPlace,
} from "./crop-place";

const full = { ox: 0, oy: 0, sw: 1, sh: 1, rotation: 0 };

test("по умолчанию широкий кадр покрывает квадрат и вылезает влево", () => {
  assert.deepEqual(defaultCropPlace(200, 100, 100, 100), { ox: -0.5, oy: 0, sw: 2, sh: 1, rotation: 0 });
});

test("окно исходника 50,0 100×100 на файле 200×100 — то же покрытие", () => {
  assert.deepEqual(sourceWindowToPlace(200, 100, { x: 50, y: 0, w: 100, h: 100 }), { ox: -0.5, oy: 0, sw: 2, sh: 1, rotation: 0 });
  const fromNorm = readCropPlace({ x: 0.25, y: 0, w: 0.5, h: 1 }, 200, 100, 100, 100);
  assert.deepEqual(fromNorm, { ox: -0.5, oy: 0, sw: 2, sh: 1, rotation: 0 });
});

test("явная укладка читается вместе с поворотом", () => {
  const p = readCropPlace({ ox: -0.2, oy: 0.1, sw: 1.5, sh: 1.2, rotation: 90 }, 10, 10, 10, 10);
  assert.deepEqual(p, { ox: -0.2, oy: 0.1, sw: 1.5, sh: 1.2, rotation: 90 });
});

test("сдвиг на 10 px в узле 100 сдвигает долю на 0.1", () => {
  assert.deepEqual(moveCropPlace(full, 10, -20, 100, 100), { ...full, ox: 0.1, oy: -0.2 });
});

test("угол SE без поворота и масштаб с фиксацией противоположного", () => {
  assert.deepEqual(cropCorner(full, 100, 100, "se"), { x: 100, y: 100 });
  assert.deepEqual(cropCorner(full, 100, 100, "nw"), { x: 0, y: 0 });
  const grown = scaleCropCorner(full, 100, 100, "se", 20, 0, null);
  assert.equal(grown.ox, 0);
  assert.equal(grown.oy, 0);
  assert.equal(grown.sw, 1.2);
  assert.equal(grown.sh, 1);
  const square = scaleCropCorner(full, 100, 100, "se", 20, 0, 1);
  assert.equal(square.sw, 1.2);
  assert.equal(square.sh, 1.2);
  assert.equal(square.ox, 0);
  assert.equal(square.oy, 0);
});

test("квадрат, повёрнутый на 90°, сохраняет углы диагонали", () => {
  const turned = { ...full, rotation: 90 };
  const se = cropCorner(turned, 100, 100, "se");
  assert.ok(Math.abs(se.x - 0) < 1e-9);
  assert.ok(Math.abs(se.y - 100) < 1e-9);
});

test("поворот заливки на 90 и норма угла", () => {
  assert.equal(rotateCropPlace(full, 90).rotation, 90);
  assert.equal(rotateCropPlace({ ...full, rotation: 170 }, 90).rotation, -100);
  assert.equal(normRotation(-190), 170);
});

test("указатель сверху уехал вправо — плюс 90° по часовой", () => {
  const d = pointerRotationDelta(0, 0, 0, -10, 10, 0);
  assert.ok(Math.abs(d - 90) < 1e-9);
});

test("пропорция 1:1 держит центр и делает высоту равной ширине", () => {
  const wide = { ox: 0, oy: 0, sw: 2, sh: 1, rotation: 0 };
  const next = placeWithAspect(wide, 100, 100, 1);
  assert.equal(next.sw, 2);
  assert.equal(next.sh, 2);
  assert.equal(next.ox, 0);
  assert.equal(next.oy, -0.5);
});
