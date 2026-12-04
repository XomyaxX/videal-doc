import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  absMatrix,
  apply,
  buildIndex,
  defaultNode,
  docToSnapshot,
  initDesignDoc,
  insertNodes,
  newUndoManager,
  normDeg,
  type NodeData,
  type NodeIndex,
  type Point,
} from "@/lib/canvas-ydoc";
import { applyFlip, mirroredOrigin, planFlip } from "./flip";

function ixOf(nodes: NodeData[]): NodeIndex {
  const rec: Record<string, NodeData> = {};
  for (const n of nodes) rec[n.id] = n;
  return buildIndex(rec);
}

function withPatches(ix: NodeIndex, patches: Record<string, Partial<NodeData>>): NodeIndex {
  const rec: Record<string, NodeData> = {};
  for (const [id, n] of Object.entries(ix.byId)) rec[id] = patches[id] ? { ...n, ...patches[id] } : n;
  return buildIndex(rec);
}

function near(a: number, b: number, eps = 1e-6) {
  assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
}

function sameAng(a: number, b: number) {
  assert.equal(normDeg(a - b), 0);
}

test("одиночный вектор: мир после H совпадает с отражением старой точки", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const v = defaultNode("vector", {
    id: "v",
    parentId: "p",
    index: "a0",
    x: 10,
    y: 20,
    w: 40,
    h: 16,
    rotation: 30,
    points: [{ x: 0, y: 4 }, { x: 40, y: 12 }],
    path: "M0 4 L40 12",
  });
  const before = ixOf([page, v]);
  const P: Point = { x: 0, y: 4 };
  const W = apply(absMatrix(before, "v"), P);
  const c = apply(absMatrix(before, "v"), { x: 20, y: 8 });
  const after = withPatches(before, planFlip(before, ["v"], "h"));
  const n = after.byId.v;
  sameAng(n.rotation, -30);
  near(n.points![0].x, 40);
  near(n.points![0].y, 4);
  near(n.points![1].x, 0);
  assert.equal(n.flipX, undefined);
  assert.ok(String(n.path).startsWith("M40"));
  const got = apply(absMatrix(after, "v"), { x: 40, y: 4 });
  near(got.x, 2 * c.x - W.x);
  near(got.y, W.y);
  assert.equal(n.x, 10);
  assert.equal(n.y, 20);
});

test("вертикаль и повтор: два H — тождество, H затем V — точка 180°", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const v = defaultNode("vector", {
    id: "v",
    parentId: "p",
    index: "a0",
    x: 0,
    y: 0,
    w: 10,
    h: 8,
    rotation: 30,
    points: [{ x: 1, y: 2 }],
  });
  let ix = ixOf([page, v]);
  ix = withPatches(ix, planFlip(ix, ["v"], "h"));
  ix = withPatches(ix, planFlip(ix, ["v"], "h"));
  sameAng(ix.byId.v.rotation, 30);
  near(ix.byId.v.points![0].x, 1);
  near(ix.byId.v.points![0].y, 2);
  ix = withPatches(ix, planFlip(ix, ["v"], "h"));
  ix = withPatches(ix, planFlip(ix, ["v"], "v"));
  sameAng(ix.byId.v.rotation, 30);
  near(ix.byId.v.points![0].x, 9);
  near(ix.byId.v.points![0].y, 6);
});

test("текст: флаг и знак поворота, повтор снимает флаг", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const t = defaultNode("text", { id: "t", parentId: "p", index: "a0", x: 5, y: 6, w: 40, h: 20, rotation: 15 });
  let ix = ixOf([page, t]);
  ix = withPatches(ix, planFlip(ix, ["t"], "h"));
  assert.equal(ix.byId.t.flipX, true);
  assert.equal(ix.byId.t.flipY, undefined);
  sameAng(ix.byId.t.rotation, -15);
  assert.equal(ix.byId.t.x, 5);
  ix = withPatches(ix, planFlip(ix, ["t"], "v"));
  assert.equal(ix.byId.t.flipX, true);
  assert.equal(ix.byId.t.flipY, true);
  sameAng(ix.byId.t.rotation, 15);
  ix = withPatches(ix, planFlip(ix, ["t"], "h"));
  assert.equal(ix.byId.t.flipX, false);
});

test("группа: ребёнок [10,30] в ширине 200 уезжает на [170,190]", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const g = defaultNode("group", { id: "g", parentId: "p", index: "a0", x: 0, y: 0, w: 200, h: 100, rotation: 0 });
  const c = defaultNode("rect", { id: "c", parentId: "g", index: "a0", x: 10, y: 4, w: 20, h: 10, rotation: 20 });
  const before = ixOf([page, g, c]);
  const after = withPatches(before, planFlip(before, ["g"], "h"));
  assert.equal(after.byId.g.x, 0);
  assert.equal(after.byId.g.flipX, undefined);
  sameAng(after.byId.g.rotation, 0);
  near(after.byId.c.x, 170);
  assert.equal(after.byId.c.y, 4);
  sameAng(after.byId.c.rotation, -20);
  const box = mirroredOrigin({ x: 10, y: 4, w: 20, h: 10 }, { x: 0, y: 0, w: 200, h: 100 }, "h");
  near(box.x, 170);
});

test("повёрнутая группа: мир ребёнка совпадает с отражением", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const g = defaultNode("group", { id: "g", parentId: "p", index: "a0", x: 50, y: 20, w: 200, h: 80, rotation: 40 });
  const c = defaultNode("vector", {
    id: "c",
    parentId: "g",
    index: "a0",
    x: 10,
    y: 5,
    w: 20,
    h: 10,
    rotation: 15,
    points: [{ x: 2, y: 3 }],
  });
  const before = ixOf([page, g, c]);
  const P = { x: 2, y: 3 };
  const W = apply(absMatrix(before, "c"), P);
  const center = { x: 50 + 100, y: 20 + 40 };
  const after = withPatches(before, planFlip(before, ["g"], "h"));
  const local = after.byId.c.points![0];
  const got = apply(absMatrix(after, "c"), local);
  near(got.x, 2 * center.x - W.x);
  near(got.y, W.y);
});

test("несколько с одним родителем меняются местами, чужие родители — на месте", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const a = defaultNode("rect", { id: "a", parentId: "p", index: "a0", x: 0, y: 0, w: 10, h: 10 });
  const b = defaultNode("rect", { id: "b", parentId: "p", index: "a1", x: 20, y: 0, w: 10, h: 10 });
  const ix = withPatches(ixOf([page, a, b]), planFlip(ixOf([page, a, b]), ["a", "b"], "h"));
  near(ix.byId.a.x, 20);
  near(ix.byId.b.x, 0);
  const f = defaultNode("frame", { id: "f", parentId: "p", index: "a2", x: 0, y: 40, w: 80, h: 40 });
  const t = defaultNode("text", { id: "t", parentId: "f", index: "a0", x: 4, y: 4, w: 20, h: 10 });
  const u = defaultNode("text", { id: "u", parentId: "p", index: "a3", x: 4, y: 4, w: 20, h: 10 });
  const mixed = ixOf([page, f, t, u]);
  const out = withPatches(mixed, planFlip(mixed, ["t", "u"], "h"));
  assert.equal(out.byId.t.x, 4);
  assert.equal(out.byId.u.x, 4);
  assert.equal(out.byId.t.flipX, true);
  assert.equal(out.byId.u.flipX, true);
});

test("радиус и градиент зеркалятся, замок и страница пропускаются", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const r = defaultNode("rect", {
    id: "r",
    parentId: "p",
    index: "a0",
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    cornerRadius: [1, 2, 3, 4],
    fills: [{ type: "linear", angle: 90, stops: [{ offset: 0, color: "#000" }, { offset: 1, color: "#fff" }] }],
  });
  const locked = defaultNode("rect", { id: "k", parentId: "p", index: "a1", x: 0, y: 0, w: 10, h: 10, locked: true, rotation: 10 });
  const ix = ixOf([page, r, locked]);
  const out = withPatches(ix, planFlip(ix, ["r", "k", "p"], "h"));
  assert.deepEqual(out.byId.r.cornerRadius, [2, 1, 4, 3]);
  const fill = out.byId.r.fills[0];
  assert.equal(fill.type, "linear");
  if (fill.type === "linear") sameAng(fill.angle, -90);
  assert.equal(out.byId.k.rotation, 10);
  assert.equal(planFlip(ix, ["p"], "v")["p"], undefined);
});

test("отмена возвращает вектор", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  insertNodes(doc, [
    defaultNode("vector", { id: "v", parentId: pageId, index: "a0", x: 0, y: 0, w: 10, h: 10, rotation: 25, points: [{ x: 1, y: 2 }] }),
  ]);
  um.stopCapturing();
  assert.equal(applyFlip(doc, ["v"], "h"), true);
  const mid = buildIndex(docToSnapshot(doc).nodes).byId.v;
  near(mid.points![0].x, 9);
  sameAng(mid.rotation, -25);
  um.undo();
  const back = buildIndex(docToSnapshot(doc).nodes).byId.v;
  near(back.points![0].x, 1);
  sameAng(back.rotation, 25);
});
