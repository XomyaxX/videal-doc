import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { defaultNode, docToSnapshot, initDesignDoc, insertNodes, LOCAL_ORIGIN, newUndoManager, updateNodes, type NodeData } from "../../canvas-ydoc";
import { defaultAutoLayout } from "./layout";
import { applyAxis, applyConstraints, boxMap, localLayoutPass, readConstraints } from "./constraints";

function frame(partial: Partial<NodeData> = {}): NodeData {
  return defaultNode("frame", { id: "f", parentId: "page", index: "a0", x: 0, y: 0, w: 100, h: 100, ...partial });
}

function rect(id: string, partial: Partial<NodeData> = {}): NodeData {
  return defaultNode("rect", { id, parentId: "f", index: "a0", x: 10, y: 20, w: 30, h: 40, ...partial });
}

test("оси: left/top, right/bottom, растяжение, центр, масштаб, нулевая старая ширина", () => {
  assert.deepEqual(applyAxis(10, 30, 100, 160, "left"), { pos: 10, size: 30 });
  assert.deepEqual(applyAxis(20, 40, 100, 160, "top"), { pos: 20, size: 40 });
  assert.deepEqual(applyAxis(10, 30, 100, 160, "right"), { pos: 70, size: 30 });
  assert.deepEqual(applyAxis(20, 40, 100, 180, "bottom"), { pos: 100, size: 40 });
  assert.deepEqual(applyAxis(10, 30, 100, 150, "left-right"), { pos: 10, size: 80 });
  assert.deepEqual(applyAxis(20, 40, 100, 130, "top-bottom"), { pos: 20, size: 70 });
  assert.deepEqual(applyAxis(10, 30, 100, 160, "center"), { pos: 40, size: 30 });
  assert.deepEqual(applyAxis(10, 30, 100, 200, "scale"), { pos: 20, size: 60 });
  assert.deepEqual(applyAxis(10, 30, 0, 50, "scale"), { pos: 10, size: 30 });
  assert.deepEqual(readConstraints({ h: "nope", v: "bottom" }), { h: "left", v: "bottom" });
  assert.deepEqual(readConstraints(null), { h: "left", v: "top" });
});

test("left/top не двигает ребёнка — старый документ при росте фрейма остаётся", () => {
  const nodes = {
    page: defaultNode("page", { id: "page" }),
    f: frame({ w: 180, h: 140 }),
    a: rect("a"),
  };
  const prev = boxMap({ ...nodes, f: frame({ w: 100, h: 100 }) });
  assert.deepEqual(applyConstraints(nodes, prev), {});
});

test("right и bottom сдвигают, left-right растягивает, центр на половину", () => {
  const base = { page: defaultNode("page", { id: "page" }), f: frame({ w: 160, h: 180 }) };
  const run = (a: NodeData) => applyConstraints({ ...base, a }, boxMap({ ...base, a, f: frame() }));
  const right = run(rect("a", { constraints: { h: "right", v: "bottom" } }));
  assert.equal(right.a.x, 70);
  assert.equal(right.a.y, 100);
  assert.equal(right.a.w, undefined);
  const stretch = run(rect("a", { constraints: { h: "left-right", v: "top" } }));
  assert.equal(stretch.a.x, undefined);
  assert.equal(stretch.a.w, 90);
  assert.equal(stretch.a.h, undefined);
  const mid = run(rect("a", { constraints: { h: "center", v: "center" } }));
  assert.equal(mid.a.x, 40);
  assert.equal(mid.a.y, 60);
  assert.equal(mid.a.w, undefined);
});

test("scale множит x/w и точки линии", () => {
  const nodes = {
    page: defaultNode("page", { id: "page" }),
    f: frame({ w: 200, h: 50 }),
    a: defaultNode("line", {
      id: "a",
      parentId: "f",
      index: "a0",
      x: 10,
      y: 5,
      w: 20,
      h: 10,
      constraints: { h: "scale", v: "scale" },
      points: [{ x: 0, y: 0 }, { x: 20, y: 10 }],
    }),
  };
  const prev = boxMap({ ...nodes, f: frame() });
  const p = applyConstraints(nodes, prev);
  assert.equal(p.a.x, 20);
  assert.equal(p.a.w, 40);
  assert.equal(p.a.y, 2.5);
  assert.equal(p.a.h, 5);
  assert.deepEqual(p.a.points, [{ x: 0, y: 0 }, { x: 40, y: 5 }]);
});

test("родитель с auto layout не двигает детей constraints", () => {
  const nodes = {
    page: defaultNode("page", { id: "page" }),
    f: frame({ w: 200, layout: { ...defaultAutoLayout(), sizing: { h: "fixed", v: "fixed" } } }),
    a: rect("a", { constraints: { h: "right", v: "bottom" } }),
  };
  const prev = boxMap({ ...nodes, f: { ...nodes.f, w: 100 } });
  assert.deepEqual(applyConstraints(nodes, prev), {});
});

test("вложенный фрейм: внешний scale тянет внутренний, тот тянет своего ребёнка", () => {
  const nodes: Record<string, NodeData> = {
    page: defaultNode("page", { id: "page" }),
    outer: frame({ id: "outer", w: 200, h: 200 }),
    inner: frame({ id: "inner", parentId: "outer", index: "a0", x: 10, y: 10, w: 40, h: 40, constraints: { h: "scale", v: "scale" } }),
    a: rect("a", { parentId: "inner", x: 4, y: 6, w: 10, h: 8, constraints: { h: "scale", v: "top" } }),
  };
  const prev = boxMap({
    ...nodes,
    outer: { ...nodes.outer, w: 100, h: 100 },
  });
  const p = applyConstraints(nodes, prev);
  assert.equal(p.inner.x, 20);
  assert.equal(p.inner.w, 80);
  assert.equal(p.inner.h, 80);
  assert.equal(p.a.x, 8);
  assert.equal(p.a.w, 20);
  assert.equal(p.a.y, undefined);
  assert.equal(p.a.h, undefined);
});

test("уже сдвинутый в этой правке ребёнок не двигается повторно; нет prev — нет сдвига", () => {
  const nodes = {
    page: defaultNode("page", { id: "page" }),
    f: frame({ w: 200 }),
    a: rect("a", { x: 50, constraints: { h: "right", v: "top" } }),
  };
  const prev = boxMap({ ...nodes, f: frame(), a: rect("a") });
  assert.deepEqual(applyConstraints(nodes, prev), {});
  assert.deepEqual(applyConstraints(nodes, {}), {});
});

test("повтор на новых размерах пустой", () => {
  const nodes = {
    page: defaultNode("page", { id: "page" }),
    f: frame({ w: 200, h: 100 }),
    a: rect("a", { constraints: { h: "right", v: "top" } }),
  };
  const prev = boxMap({ ...nodes, f: frame() });
  const p = applyConstraints(nodes, prev);
  const next = { ...nodes, a: { ...nodes.a, ...p.a } };
  assert.deepEqual(applyConstraints(next, boxMap(next)), {});
});

test("масштаб fixed-раскладки: constraints ширит фрейм, fill ребёнка догоняет", () => {
  const nodes: Record<string, NodeData> = {
    page: defaultNode("page", { id: "page" }),
    outer: frame({ id: "outer", w: 200, h: 80 }),
    inner: frame({
      id: "inner",
      parentId: "outer",
      index: "a0",
      x: 0,
      y: 0,
      w: 100,
      h: 40,
      constraints: { h: "scale", v: "top" },
      layout: { ...defaultAutoLayout(), padding: [0, 0, 0, 0], gap: 0, sizing: { h: "fixed", v: "fixed" } },
    }),
    a: rect("a", { parentId: "inner", x: 0, y: 0, w: 100, h: 40, layout: { sizing: { h: "fill", v: "fixed" } } }),
  };
  const prev = boxMap({ ...nodes, outer: { ...nodes.outer, w: 100 } });
  const { patches } = localLayoutPass(nodes, prev);
  assert.equal(patches.inner.w, 200);
  assert.equal(patches.a.w, 200);
});

test("размер фрейма и сдвиг ребёнка — один шаг undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const f = frame({ parentId: pageId, w: 100 });
  const a = rect("a", { constraints: { h: "right", v: "top" }, x: 60, y: 0, w: 40, h: 10 });
  insertNodes(doc, [f, a]);
  const um = newUndoManager(doc);
  um.stopCapturing();
  const before = boxMap(docToSnapshot(doc).nodes);
  doc.transact(() => updateNodes(doc, { f: { w: 180 } }, LOCAL_ORIGIN), LOCAL_ORIGIN);
  const { patches } = localLayoutPass(docToSnapshot(doc).nodes, before);
  assert.equal(patches.a.x, 140);
  doc.transact(() => updateNodes(doc, patches, LOCAL_ORIGIN), LOCAL_ORIGIN);
  assert.equal(um.undoStack.length, 1);
  um.undo();
  const back = docToSnapshot(doc).nodes;
  assert.equal(back.f.w, 100);
  assert.equal(back.a.x, 60);
});
