import { test } from "node:test";
import assert from "node:assert/strict";
import { readSides, sideBands, strokeWidthPatch, supportsSideStroke, withSides } from "./stroke-sides";

const stroke = { color: "#111111", width: 2, align: "inside" as const };

test("без поля sides обводка остаётся общей", () => {
  assert.equal(readSides(stroke), null);
  assert.equal(supportsSideStroke("rect"), true);
  assert.equal(supportsSideStroke("ellipse"), false);
  assert.equal(supportsSideStroke("text"), false);
  const next = strokeWidthPatch(stroke, 4);
  assert.equal(next.width, 4);
  assert.equal(next.sides, undefined);
});

test("стороны пишутся по отдельности и снимаются", () => {
  const on = withSides(stroke, { top: 1, right: 2, bottom: 0, left: 8 });
  assert.equal(on.width, 8);
  assert.deepEqual(on.sides, { top: 1, right: 2, bottom: 0, left: 8 });
  const all = strokeWidthPatch(on, 3);
  assert.deepEqual(all.sides, { top: 3, right: 3, bottom: 3, left: 3 });
  assert.equal(all.width, 3);
  const off = withSides(all, null);
  assert.equal(off.sides, undefined);
  assert.equal(off.width, 3);
  assert.equal(off.color, "#111111");
});

test("полосы внутри, по центру и снаружи", () => {
  const sides = { top: 4, right: 0, bottom: 2, left: 6 };
  assert.deepEqual(sideBands(100, 50, sides, "inside"), [
    { side: "top", x: 0, y: 0, w: 100, h: 4 },
    { side: "bottom", x: 0, y: 48, w: 100, h: 2 },
    { side: "left", x: 0, y: 0, w: 6, h: 50 },
  ]);
  assert.deepEqual(sideBands(100, 50, { top: 4, right: 4, bottom: 0, left: 0 }, "center"), [
    { side: "top", x: 0, y: -2, w: 100, h: 4 },
    { side: "right", x: 98, y: 0, w: 4, h: 50 },
  ]);
  assert.deepEqual(sideBands(100, 50, { top: 4, right: 0, bottom: 0, left: 0 }, "outside"), [
    { side: "top", x: 0, y: -4, w: 100, h: 4 },
  ]);
  assert.deepEqual(sideBands(100, 50, { top: 0, right: 0, bottom: 0, left: 0 }, "inside"), []);
});
