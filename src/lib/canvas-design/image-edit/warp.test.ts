import assert from "node:assert/strict";
import { test } from "node:test";
import { allocBuffer, bufferFromPixels, samePixels } from "./buffer";
import { applyAffine, applyHomography, homographyFromQuads, identityGrid, liquifyDelta, perspectiveBuffer, scaleBuffer, scaleMatrix, scaledSize, skewMatrix, warpBuffer, warpPoint } from "./warp";

test("матрица наклона и масштаба", () => {
  const p = applyAffine(skewMatrix(45, 0), 0, 10);
  assert.ok(Math.abs(p.x - 10) < 1e-9);
  assert.ok(Math.abs(p.y - 10) < 1e-9);
  const q = applyAffine(skewMatrix(0, 45), 10, 0);
  assert.ok(Math.abs(q.x - 10) < 1e-9);
  assert.ok(Math.abs(q.y - 10) < 1e-9);
  const s = applyAffine(scaleMatrix(2, 3), 4, 5);
  assert.deepEqual(s, { x: 8, y: 15 });
  assert.deepEqual(scaledSize(10, 20, 2, 0.5), { width: 20, height: 10 });
});

test("гомография переносит единичный квадрат", () => {
  const src = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ] as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  const dst = [
    { x: 2, y: 3 },
    { x: 3, y: 3 },
    { x: 3, y: 4 },
    { x: 2, y: 4 },
  ] as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  const H = homographyFromQuads(src, dst);
  assert.ok(H);
  const m = applyHomography(H!, { x: 0.25, y: 0.5 });
  assert.ok(Math.abs(m.x - 2.25) < 1e-6, `x=${m.x}`);
  assert.ok(Math.abs(m.y - 3.5) < 1e-6, `y=${m.y}`);
});

test("сетка 3×3: тождество и сдвиг центра", () => {
  const id = identityGrid(3, 3);
  const a = warpPoint(id, 3, 3, 0.25, 0.25);
  assert.ok(Math.abs(a.x - 0.25) < 1e-9 && Math.abs(a.y - 0.25) < 1e-9);
  const moved = id.map((p, i) => (i === 4 ? { x: 0.8, y: 0.2 } : p));
  const c = warpPoint(moved, 3, 3, 0.5, 0.5);
  assert.ok(Math.abs(c.x - 0.8) < 1e-9 && Math.abs(c.y - 0.2) < 1e-9);
  const src = bufferFromPixels(2, 2, [1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255]);
  assert.ok(samePixels(warpBuffer(src, identityGrid(3, 3), 3, 3), src));
  const quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ] as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  assert.ok(samePixels(perspectiveBuffer(src, quad), src));
});

test("пластика: вздутие, сжатие, сдвиг", () => {
  const bloat = liquifyDelta(5, 0, 0, 0, 10, "bloat", 1);
  assert.ok(Math.abs(bloat.x - 2.5) < 1e-9 && bloat.y === 0);
  const pinch = liquifyDelta(5, 0, 0, 0, 10, "pinch", 1);
  assert.ok(Math.abs(pinch.x + 2.5) < 1e-9);
  const shift = liquifyDelta(0, 0, 0, 0, 10, "shift", 1, 1, 0);
  assert.ok(Math.abs(shift.x - 10) < 1e-9 && shift.y === 0);
  assert.deepEqual(liquifyDelta(10, 0, 0, 0, 10, "bloat", 1), { x: 0, y: 0 });
  assert.deepEqual(liquifyDelta(0, 0, 0, 0, 10, "bloat", 1), { x: 0, y: 0 });
  const solid = allocBuffer(2, 2, [4, 5, 6, 255]);
  const scaled = scaleBuffer(solid, 2, 1);
  assert.equal(scaled.width, 4);
  assert.equal(scaled.height, 2);
  assert.equal(scaled.data[0], 4);
  assert.equal(scaled.data[scaled.data.length - 1], 255);
});
