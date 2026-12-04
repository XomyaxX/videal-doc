import { test } from "node:test";
import assert from "node:assert/strict";
import { measureGap, measureToParent, resolveAltMeasures } from "./alt-measure";

test("зазор сбоку: одна горизонталь по середине пересечения", () => {
  const lines = measureGap({ x: 0, y: 0, w: 40, h: 20 }, { x: 70, y: 5, w: 10, h: 10 });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].axis, "x");
  assert.equal(lines[0].distance, 30);
  assert.deepEqual([lines[0].x1, lines[0].x2], [40, 70]);
  assert.equal(lines[0].y1, 10);
  assert.equal(lines[0].y2, 10);
});

test("объекты по диагонали: и горизонталь, и вертикаль", () => {
  const lines = measureGap({ x: 0, y: 0, w: 10, h: 10 }, { x: 30, y: 40, w: 10, h: 10 });
  const x = lines.find((l) => l.axis === "x");
  const y = lines.find((l) => l.axis === "y");
  assert.ok(x && y);
  assert.equal(x.distance, 20);
  assert.equal(y.distance, 30);
  assert.deepEqual([x.x1, x.y1, x.x2, x.y2], [10, 5, 30, 5]);
  assert.deepEqual([y.x1, y.y1, y.x2, y.y2], [5, 10, 5, 40]);
});

test("пересечение по обеим осям не даёт внешнего зазора", () => {
  assert.deepEqual(measureGap({ x: 0, y: 0, w: 40, h: 40 }, { x: 10, y: 10, w: 10, h: 10 }), []);
});

test("отступы до родителя со знаком", () => {
  const lines = measureToParent({ x: 10, y: 20, w: 30, h: 40 }, { x: 0, y: 0, w: 100, h: 80 });
  const by = Object.fromEntries(lines.map((l) => [l.axis + l.distance, l]));
  assert.equal(lines.length, 4);
  assert.equal(lines.find((l) => l.x1 === 0 && l.axis === "x")?.distance, 10);
  assert.equal(lines.find((l) => l.x2 === 100)?.distance, 60);
  assert.equal(lines.find((l) => l.y1 === 0)?.distance, 20);
  assert.equal(lines.find((l) => l.y2 === 80)?.distance, 20);
  assert.equal(by.x10.y1, 40);
  const stuck = measureToParent({ x: -4, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 50, h: 20 });
  assert.equal(stuck.find((l) => l.x2 === -4 || l.x1 === 0 && l.distance < 0)?.distance, -4);
  assert.deepEqual(measureToParent({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 0, h: 0 }), []);
});

test("Alt: чужой объект, родитель и пустая страница", () => {
  const selection = { x: 10, y: 10, w: 20, h: 20 };
  const sibling = { x: 50, y: 10, w: 10, h: 20 };
  const parent = { x: 0, y: 0, w: 100, h: 80 };
  const gap = resolveAltMeasures({ selection, parent, hover: sibling });
  assert.equal(gap.length, 1);
  assert.equal(gap[0].distance, 20);
  const pad = resolveAltMeasures({ selection, parent, hover: null });
  assert.equal(pad.length, 4);
  assert.equal(pad.find((l) => l.x1 === 0)?.distance, 10);
  const onParent = resolveAltMeasures({ selection, parent, hover: parent, hoverIsParent: true });
  assert.equal(onParent.length, 4);
  assert.deepEqual(resolveAltMeasures({ selection: null, parent, hover: sibling }), []);
  assert.deepEqual(resolveAltMeasures({ selection, parent: { x: 0, y: 0, w: 0, h: 0 }, hover: null }), []);
  assert.deepEqual(resolveAltMeasures({ selection, parent, hover: selection }), pad);
});
