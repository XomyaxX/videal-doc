import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultNode, type NodeData } from "../../canvas-ydoc";
import { alignBoxes, alignNodes, distributeBoxes, distributeNodes, equalizeGapBoxes, equalizeNodes } from "./align";

function box(id: string, x: number, y: number, w: number, h: number) {
  return { id, x, y, w, h };
}

function node(id: string, x: number, y: number, w = 10, h = 10, partial: Partial<NodeData> = {}) {
  return defaultNode("rect", { id, parentId: "f", index: id, x, y, w, h, ...partial });
}

test("выравнивание нескольких по общей рамке: лево, центр, право, верх, середина, низ", () => {
  const boxes = [box("a", 0, 10, 10, 10), box("b", 30, 0, 20, 40)];
  assert.deepEqual(alignBoxes(boxes, "left").map((b) => b.x), [0, 0]);
  assert.deepEqual(alignBoxes(boxes, "right").map((b) => b.x), [40, 30]);
  assert.deepEqual(alignBoxes(boxes, "center").map((b) => b.x), [20, 15]);
  assert.deepEqual(alignBoxes(boxes, "top").map((b) => b.y), [0, 0]);
  assert.deepEqual(alignBoxes(boxes, "bottom").map((b) => b.y), [30, 0]);
  assert.deepEqual(alignBoxes(boxes, "middle").map((b) => b.y), [15, 0]);
});

test("один объект выравнивается по рамке родителя-фрейма", () => {
  const parent = defaultNode("frame", { id: "f", w: 100, h: 80 });
  const n = node("a", 5, 5, 20, 10);
  const right = alignNodes([n], parent, "right");
  assert.ok("patches" in right);
  if (!("patches" in right)) return;
  assert.equal(right.patches.a.x, 80);
  const mid = alignNodes([n], parent, "middle");
  assert.ok("patches" in mid && mid.patches.a.y === 35);
  const page = defaultNode("page", { id: "p", w: 0, h: 0 });
  const bad = alignNodes([n], page, "left");
  assert.ok("error" in bad);
});

test("разные родители и залоченный объект", () => {
  const a = node("a", 0, 0);
  const b = node("b", 20, 0, 10, 10, { parentId: "other" });
  const mixed = alignNodes([a, b], null, "left");
  assert.ok("error" in mixed);
  const locked = node("c", 10, 0, 10, 10, { locked: true });
  const ok = alignNodes([a, locked], null, "right");
  assert.ok("patches" in ok);
  if (!("patches" in ok)) return;
  assert.equal(ok.patches.c, undefined);
  assert.equal(ok.patches.a.x, 10);
});

test("распределение по горизонтали и вертикали сохраняет крайние", () => {
  const boxes = [box("a", 0, 0, 10, 10), box("b", 20, 5, 10, 10), box("c", 100, 0, 10, 10)];
  const h = distributeBoxes(boxes, "h");
  assert.equal(h[0].x, 0);
  assert.equal(h[2].x, 100);
  assert.equal(h[1].x, 50);
  const v = distributeBoxes(
    [box("a", 0, 0, 10, 10), box("b", 0, 15, 10, 10), box("c", 0, 80, 10, 20)],
    "v",
  );
  assert.equal(v[0].y, 0);
  assert.equal(v[2].y, 80);
  assert.equal(v[1].y, 40);
  const few = distributeNodes([node("a", 0, 0), node("b", 10, 0)], "h");
  assert.ok("error" in few);
});

test("привести отступы к одному: средний зазор от первого, без растягивания до края", () => {
  const boxes = [box("a", 0, 0, 10, 10), box("b", 20, 0, 10, 10), box("c", 40, 0, 10, 10)];
  // зазоры 10 и 10 → средний 10, уже ровно
  const same = equalizeGapBoxes(boxes, "h");
  assert.deepEqual(same.map((b) => b.x), [0, 20, 40]);
  const uneven = equalizeGapBoxes([box("a", 0, 0, 10, 10), box("b", 30, 0, 10, 10), box("c", 50, 0, 10, 10)], "h");
  // зазоры 20 и 10, средний 15 → 0, 25, 50
  assert.deepEqual(uneven.map((b) => b.x), [0, 25, 50]);
  const nodes = equalizeNodes(
    [node("a", 0, 0, 10, 10), node("b", 0, 40, 10, 10), node("c", 0, 60, 10, 10)],
    "v",
  );
  assert.ok("patches" in nodes);
  if (!("patches" in nodes)) return;
  // зазоры 30 и 10, средний 20 → y: 0, 30, 60
  assert.equal(nodes.patches.b.y, 30);
  assert.equal(nodes.patches.c, undefined);
});
