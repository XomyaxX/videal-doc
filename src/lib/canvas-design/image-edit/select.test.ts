import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps } from "./apply";
import { allocBuffer, bufferFromPixels } from "./buffer";
import { countMask, pointInPoly, selectionMask } from "./select";
import type { SelectionOp } from "./types";

test("лассо и прямоугольник, инверсия", () => {
  assert.equal(pointInPoly(0.25, 0.25, [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }, { x: 0, y: 0.5 }]), true);
  assert.equal(pointInPoly(0.8, 0.8, [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }, { x: 0, y: 0.5 }]), false);
  const rect: SelectionOp = { kind: "selection", shape: "rect", rect: { x: 0, y: 0, w: 0.5, h: 0.5 }, action: "delete", invert: false };
  const m = selectionMask(4, 4, rect);
  assert.equal(countMask(m), 4);
  assert.equal(countMask(selectionMask(4, 4, { ...rect, invert: true })), 12);
  const lasso: SelectionOp = {
    kind: "selection",
    shape: "lasso",
    points: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }, { x: 0, y: 0.5 }],
    action: "delete",
    invert: false,
  };
  assert.equal(countMask(selectionMask(4, 4, lasso)), 4);
});

test("удаление гасит альфу, заливка кладёт цвет", () => {
  const src = allocBuffer(2, 2, [9, 8, 7, 255]);
  const del = applyOps(src, [{ kind: "selection", shape: "rect", rect: { x: 0, y: 0, w: 0.5, h: 0.5 }, action: "delete", invert: false }]);
  assert.equal(del.data[0], 9);
  assert.equal(del.data[3], 0);
  assert.equal(del.data[7], 255);
  const fill = applyOps(src, [{ kind: "selection", shape: "rect", rect: { x: 0, y: 0, w: 0.5, h: 0.5 }, action: "fill", color: { r: 0, g: 0, b: 255, a: 1 }, invert: false }]);
  assert.deepEqual([...fill.data.slice(0, 4)], [0, 0, 255, 255]);
  const kept = bufferFromPixels(1, 1, [9, 8, 7, 255]);
  applyOps(kept, [{ kind: "selection", shape: "rect", rect: { x: 0, y: 0, w: 1, h: 1 }, action: "delete", invert: false }]);
  assert.equal(kept.data[0], 9);
});
