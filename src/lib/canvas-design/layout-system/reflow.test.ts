import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultNode, type NodeData } from "../../canvas-ydoc";
import { defaultAutoLayout } from "./layout";
import { reflowAutoLayout } from "./reflow";

function frame(partial: Partial<NodeData> = {}) {
  return defaultNode("frame", {
    id: "f",
    parentId: "page",
    index: "a0",
    x: 0,
    y: 0,
    w: 200,
    h: 200,
    layout: defaultAutoLayout(),
    ...partial,
  });
}

function rect(id: string, x: number, y: number, w: number, h: number, index: string, parent = "f"): NodeData {
  return defaultNode("rect", { id, parentId: parent, index, x, y, w, h });
}

test("раскладка hug ставит детей в ряд и сжимает фрейм", () => {
  const nodes = {
    page: defaultNode("page", { id: "page" }),
    f: frame(),
    a: rect("a", 0, 0, 20, 10, "a0"),
    b: rect("b", 0, 0, 30, 12, "a1"),
  };
  const p = reflowAutoLayout(nodes);
  assert.equal(p.f.w, 8 + 20 + 8 + 30 + 8);
  assert.equal(p.f.h, 8 + 12 + 8);
  assert.equal(p.a.x, 8);
  assert.equal(p.b.x, 8 + 20 + 8);
  assert.equal(p.a.y, 8);
  const again = reflowAutoLayout({
    ...nodes,
    f: { ...nodes.f, ...p.f },
    a: { ...nodes.a, ...p.a },
    b: { ...nodes.b, ...p.b },
  });
  assert.deepEqual(again, {});
});

test("перетаскивание правее соседа меняет порядок index", () => {
  const laid = {
    page: defaultNode("page", { id: "page" }),
    f: frame({ w: 100, h: 40, layout: { ...defaultAutoLayout(), sizing: { h: "fixed", v: "fixed" }, padding: [0, 0, 0, 0], gap: 0 } }),
    a: rect("a", 0, 0, 10, 10, "a0"),
    b: rect("b", 10, 0, 10, 10, "a1"),
  };
  // a перетащили вправо за центр b
  laid.a = { ...laid.a, x: 30 };
  const p = reflowAutoLayout(laid);
  assert.equal(p.b.index, "a0");
  assert.equal(p.a.index, "a1");
  assert.equal(p.b.x, 0);
  assert.equal(p.a.x, 10);
});

test("вложенный hug: внешний фрейм видит новую ширину внутреннего", () => {
  const innerLayout = { ...defaultAutoLayout(), padding: [0, 0, 0, 0], gap: 0, sizing: { h: "hug" as const, v: "hug" as const } };
  const outerLayout = { ...defaultAutoLayout(), padding: [0, 0, 0, 0], gap: 0, sizing: { h: "hug" as const, v: "hug" as const } };
  const nodes: Record<string, NodeData> = {
    page: defaultNode("page", { id: "page" }),
    outer: frame({ id: "outer", w: 10, h: 10, layout: outerLayout }),
    inner: frame({ id: "inner", parentId: "outer", index: "a0", w: 10, h: 10, layout: innerLayout }),
    a: rect("a", 0, 0, 40, 15, "a0", "inner"),
  };
  const p = reflowAutoLayout(nodes);
  assert.equal(p.inner.w, 40);
  assert.equal(p.inner.h, 15);
  assert.equal(p.outer.w, 40);
  assert.equal(p.outer.h, 15);
});

test("документ без layout не меняется", () => {
  const nodes = {
    page: defaultNode("page", { id: "page" }),
    a: rect("a", 3, 4, 10, 10, "a0", "page"),
  };
  assert.deepEqual(reflowAutoLayout(nodes), {});
});
