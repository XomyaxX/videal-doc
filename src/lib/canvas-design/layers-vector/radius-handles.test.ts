import { test } from "node:test";
import assert from "node:assert/strict";
import { maxCorner, pickRadiusHandle, radiusDrag, radiusFromPointer, radiusHandleLocal, radiusPatch, readRadii } from "./radius-handles";

const close = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test("радиусы: пусто и отрицательные становятся нулём", () => {
  assert.deepEqual(readRadii({}), [0, 0, 0, 0]);
  assert.deepEqual(readRadii({ cornerRadius: [4, -2, 1, 8] }), [4, 0, 1, 8]);
  assert.deepEqual(radiusPatch([1.226, 0, 3, 4]).cornerRadius, [1.23, 0, 3, 4]);
});

test("угол: диагональ даёт радиус, сосед ограничивает", () => {
  close(radiusFromPointer(100, 80, 0, { x: 20, y: 20 }), 20);
  close(radiusFromPointer(100, 80, 0, { x: -10, y: -4 }), 0);
  close(radiusFromPointer(100, 80, 1, { x: 85, y: 15 }), 15);
  close(radiusFromPointer(100, 80, 2, { x: 90, y: 70 }), 10);
  assert.equal(maxCorner(100, 80, [10, 30, 0, 0], 0), 70);
  assert.equal(maxCorner(100, 40, [0, 100, 0, 0], 0), 0);
  const dragged = radiusDrag(100, 80, [0, 30, 0, 0], 0, { x: 90, y: 90 });
  close(dragged[0], 70);
  assert.equal(dragged[1], 30);
});

test("ручка: нулевой радиус внутри угла, попадание в ближайшую", () => {
  const at = radiusHandleLocal(100, 80, 0, 0, 14);
  close(at.x, 14);
  close(at.y, 14);
  const far = radiusHandleLocal(100, 80, 2, 40, 14);
  close(far.x, 60);
  close(far.y, 40);
  const handles = [
    { corner: 0 as const, x: 0, y: 0 },
    { corner: 1 as const, x: 20, y: 0 },
    { corner: 2 as const, x: 0, y: 20 },
  ];
  assert.equal(pickRadiusHandle({ x: 2, y: 1 }, handles, 1), 0);
  assert.equal(pickRadiusHandle({ x: 18, y: 2 }, handles, 1), 1);
  assert.equal(pickRadiusHandle({ x: 40, y: 0 }, handles, 1), null);
});
