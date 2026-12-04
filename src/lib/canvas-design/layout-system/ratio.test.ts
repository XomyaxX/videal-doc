import { test } from "node:test";
import assert from "node:assert/strict";
import { sizeWithLock } from "./ratio";

test("без замка меняется только одна сторона", () => {
  assert.deepEqual(sizeWithLock(100, 50, "w", 80, false), { w: 80 });
  assert.deepEqual(sizeWithLock(100, 50, "h", 20, false), { h: 20 });
});

test("замок держит отношение сторон и не делит на ноль", () => {
  assert.deepEqual(sizeWithLock(100, 50, "w", 200, true), { w: 200, h: 100 });
  assert.deepEqual(sizeWithLock(100, 50, "h", 25, true), { w: 50, h: 25 });
  assert.deepEqual(sizeWithLock(0, 40, "w", 10, true), { w: 10 });
  assert.deepEqual(sizeWithLock(80, 0, "h", 12, true), { h: 12 });
  assert.deepEqual(sizeWithLock(100, 40, "w", -5, true), { w: 0, h: 0 });
});
