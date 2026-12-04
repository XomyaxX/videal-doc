import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { sceneToSvg, type RawDoc } from "@videal-doc/canvas-export-import";
import {
  absMatrix,
  apply,
  buildIndex,
  childrenOf,
  defaultNode,
  docToSnapshot,
  initDesignDoc,
  insertNodes,
  newUndoManager,
  nodesMap,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import { applyBoolean, booleanResultPath, clipOperands, filledArea, flattenBooleans, type BooleanOp } from "./boolean";
import { parsePath, pathBounds } from "./path";

function rect(id: string, x: number, y: number, w: number, h: number, index = "a0"): NodeData {
  return defaultNode("rect", { id, parentId: "p", index, x, y, w, h, rotation: 0 });
}

function area(nodes: NodeData[], op: BooleanOp): number {
  return filledArea(clipOperands(nodes, op));
}

function near(a: number, b: number, eps = 0.6) {
  assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
}

function read(doc: Y.Doc): NodeIndex {
  return buildIndex(docToSnapshot(doc).nodes);
}

function raw(doc: Y.Doc): RawDoc {
  const nodes: Record<string, unknown> = {};
  nodesMap(doc).forEach((v, id) => {
    nodes[id] = v.toJSON();
  });
  return { nodes } as RawDoc;
}

test("union: перекрытие, раздельные, вложенный, совпадение", () => {
  near(area([rect("a", 0, 0, 10, 10), rect("b", 5, 0, 10, 10, "a1")], "union"), 150);
  near(area([rect("a", 0, 0, 10, 10), rect("b", 20, 0, 10, 10, "a1")], "union"), 200);
  near(area([rect("a", 0, 0, 20, 20), rect("b", 5, 5, 10, 10, "a1")], "union"), 400);
  near(area([rect("a", 0, 0, 10, 10), rect("b", 0, 0, 10, 10, "a1")], "union"), 100);
  const mp = clipOperands([rect("a", 0, 0, 10, 10), rect("b", 5, 0, 10, 10, "a1")], "union");
  assert.equal(filledArea(mp) > 0, true);
  assert.equal(pointIn(mp, 2, 5), true);
  assert.equal(pointIn(mp, 12, 5), true);
  assert.equal(pointIn(mp, 30, 5), false);
});

test("subtract: угол, мимо, накрытие, два выреза", () => {
  near(area([rect("a", 0, 0, 20, 20), rect("b", 0, 0, 10, 10, "a1")], "subtract"), 300);
  near(area([rect("a", 0, 0, 20, 20), rect("b", 100, 100, 10, 10, "a1")], "subtract"), 400);
  near(area([rect("a", 0, 0, 20, 20), rect("b", -5, -5, 30, 30, "a1")], "subtract"), 0);
  near(area([rect("a", 0, 0, 20, 20), rect("b", 0, 0, 5, 5, "a1"), rect("c", 10, 10, 5, 5, "a2")], "subtract"), 350);
  const mp = clipOperands([rect("a", 0, 0, 20, 20), rect("b", 0, 0, 10, 10, "a1")], "subtract");
  assert.equal(pointIn(mp, 15, 15), true);
  assert.equal(pointIn(mp, 2, 2), false);
});

test("intersect: перекрытие, раздельные, вложенный, тройное", () => {
  near(area([rect("a", 0, 0, 10, 10), rect("b", 5, 0, 10, 10, "a1")], "intersect"), 50);
  near(area([rect("a", 0, 0, 10, 10), rect("b", 20, 0, 10, 10, "a1")], "intersect"), 0);
  near(area([rect("a", 0, 0, 20, 20), rect("b", 5, 5, 10, 10, "a1")], "intersect"), 100);
  near(area([rect("a", 0, 0, 10, 10), rect("b", 5, 0, 10, 10, "a1"), rect("c", 5, 5, 10, 10, "a2")], "intersect"), 25);
  const mp = clipOperands([rect("a", 0, 0, 10, 10), rect("b", 5, 0, 10, 10, "a1")], "intersect");
  assert.equal(pointIn(mp, 7, 5), true);
  assert.equal(pointIn(mp, 1, 5), false);
});

test("exclude: перекрытие, раздельные, совпадение, вложенный", () => {
  near(area([rect("a", 0, 0, 10, 10), rect("b", 5, 0, 10, 10, "a1")], "exclude"), 100);
  near(area([rect("a", 0, 0, 10, 10), rect("b", 20, 0, 10, 10, "a1")], "exclude"), 200);
  near(area([rect("a", 0, 0, 10, 10), rect("b", 0, 0, 10, 10, "a1")], "exclude"), 0);
  near(area([rect("a", 0, 0, 20, 20), rect("b", 5, 5, 10, 10, "a1")], "exclude"), 300);
  const mp = clipOperands([rect("a", 0, 0, 10, 10), rect("b", 5, 0, 10, 10, "a1")], "exclude");
  assert.equal(pointIn(mp, 2, 5), true);
  assert.equal(pointIn(mp, 7, 5), false);
  assert.equal(pointIn(mp, 12, 5), true);
});

function pointIn(mp: ReturnType<typeof clipOperands>, x: number, y: number): boolean {
  let n = 0;
  for (const poly of mp) {
    for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i];
        const b = ring[i + 1];
        if ((a[1] > y) !== (b[1] > y)) {
          const xint = a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
          if (x < xint) n++;
        }
      }
    }
  }
  return n % 2 === 1;
}

test("узел boolean: нижний первый, вычитание режет нижний, один undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  insertNodes(doc, [
    defaultNode("rect", { id: "bottom", parentId: pageId, index: "a0", x: 0, y: 0, w: 20, h: 20 }),
    defaultNode("rect", { id: "top", parentId: pageId, index: "a1", x: 0, y: 0, w: 10, h: 10, rotation: 0 }),
  ]);
  um.stopCapturing();
  const before = apply(absMatrix(read(doc), "top"), { x: 0, y: 0 });
  const id = applyBoolean(doc, ["top", "bottom"], "subtract");
  assert.ok(id);
  const ix = read(doc);
  assert.equal(ix.byId[id!].type, "boolean");
  assert.equal(ix.byId[id!].name, "Вычитание");
  assert.equal(ix.byId[id!].op, "subtract");
  assert.equal(ix.byId[id!].booleanOp, "subtract");
  assert.deepEqual(childrenOf(ix, id!).map((k) => k.id), ["bottom", "top"]);
  near(filledArea(clipOperands(childrenOf(ix, id!), "subtract")), 300);
  const after = apply(absMatrix(ix, "top"), { x: 0, y: 0 });
  near(after.x, before.x, 1e-3);
  near(after.y, before.y, 1e-3);
  assert.equal(applyBoolean(doc, ["top"], "union"), null);
  um.undo();
  const back = read(doc);
  assert.equal(back.byId[id!], undefined);
  assert.equal(back.byId.bottom.parentId, pageId);
  assert.equal(back.byId.bottom.type, "rect");
  assert.equal(Object.values(back.byId).some((n) => n.type === "group" || n.type === "boolean"), false);
});

test("чужой родитель не меняет документ", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [
    defaultNode("frame", { id: "f", parentId: pageId, index: "a0", x: 0, y: 0, w: 40, h: 40 }),
    defaultNode("rect", { id: "in", parentId: "f", index: "a0", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("rect", { id: "out", parentId: pageId, index: "a1", x: 50, y: 0, w: 10, h: 10 }),
  ]);
  assert.equal(applyBoolean(doc, ["in", "out"], "union"), null);
  assert.equal(read(doc).byId.in.parentId, "f");
});

test("сплющить: vector с path на месте boolean, один undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  insertNodes(doc, [
    defaultNode("rect", { id: "a", parentId: pageId, index: "a0", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("rect", { id: "b", parentId: pageId, index: "a1", x: 20, y: 0, w: 10, h: 10 }),
  ]);
  um.stopCapturing();
  const id = applyBoolean(doc, ["a", "b"], "union");
  assert.ok(id);
  const box = read(doc).byId[id!];
  um.stopCapturing();
  const made = flattenBooleans(doc, [id!]);
  assert.equal(made.length, 1);
  const ix = read(doc);
  const v = ix.byId[made[0]];
  assert.equal(v.type, "vector");
  assert.equal(v.parentId, pageId);
  assert.equal(v.x, box.x);
  assert.equal(v.y, box.y);
  near(v.w, box.w, 1e-3);
  near(v.h, box.h, 1e-3);
  assert.equal(v.rotation, box.rotation);
  assert.equal(v.pathW, v.w);
  assert.equal(v.pathH, v.h);
  assert.equal(ix.byId[id!], undefined);
  assert.equal(ix.byId.a, undefined);
  const b = pathBounds(parsePath(String(v.path)));
  assert.ok(b);
  near(b!.w, 30, 1);
  near(b!.h, 10, 1);
  um.undo();
  const back = read(doc);
  assert.equal(back.byId[id!].type, "boolean");
  assert.deepEqual(childrenOf(back, id!).map((k) => k.id), ["a", "b"]);
  assert.equal(back.byId[made[0]], undefined);
});

test("svg: vector d и boolean попадают как path", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const d = "M0 0 L40 0 L40 20 Z";
  insertNodes(doc, [
    defaultNode("vector", {
      id: "v",
      parentId: pageId,
      index: "a0",
      x: 0,
      y: 0,
      w: 40,
      h: 20,
      path: d,
      fills: [{ type: "solid", color: "#FF0000" }],
    }),
    defaultNode("rect", { id: "a", parentId: pageId, index: "a1", x: 50, y: 0, w: 10, h: 10 }),
    defaultNode("rect", { id: "b", parentId: pageId, index: "a2", x: 55, y: 0, w: 10, h: 10 }),
  ]);
  const id = applyBoolean(doc, ["a", "b"], "union");
  assert.ok(id);
  const svg = sceneToSvg(raw(doc), { rootId: pageId });
  assert.match(svg, /<path/);
  assert.ok(svg.includes(d), svg.slice(0, 400));
  const only = sceneToSvg(raw(doc), { rootId: id! });
  assert.match(only, /<path/);
});

test("контур boolean совпадает с clipOperands", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const node = defaultNode("boolean", { id: "b", parentId: "p", index: "a0", x: 0, y: 0, w: 30, h: 10, op: "union", booleanOp: "union" });
  const a = rect("a", 0, 0, 10, 10, "a0");
  a.parentId = "b";
  const c = rect("c", 20, 0, 10, 10, "a1");
  c.parentId = "b";
  const ix = buildIndex({ p: page, b: node, a, c });
  const d = booleanResultPath(ix, "b");
  const bounds = pathBounds(parsePath(d));
  assert.ok(bounds);
  near(bounds!.w, 30, 1);
  near(filledArea(clipOperands([a, c], "union")), 200);
});
