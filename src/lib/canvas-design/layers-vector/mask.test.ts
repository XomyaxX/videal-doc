import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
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
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import { applyMask, maskOutline, releaseMasks, toggleMask, tracePath, type TraceCtx } from "./mask";
import { flattenPath, parsePath, pathBounds } from "./path";
import { nodeShapePath, polygonVertices } from "./shapes";

function ixOf(nodes: NodeData[]): NodeIndex {
  const rec: Record<string, NodeData> = {};
  for (const n of nodes) rec[n.id] = n;
  return buildIndex(rec);
}

function near(a: number, b: number, eps = 1e-4) {
  assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
}

function world(ix: NodeIndex, id: string) {
  return apply(absMatrix(ix, id), { x: 0, y: 0 });
}

function read(doc: Y.Doc): NodeIndex {
  return buildIndex(docToSnapshot(doc).nodes);
}

function inside(d: string, x: number, y: number): boolean {
  let n = 0;
  for (const s of flattenPath(parsePath(d), 0.25)) {
    const pts = s.points;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (!s.closed && i === pts.length - 1) break;
      if ((a.y > y) !== (b.y > y)) {
        const xint = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
        if (x < xint) n++;
      }
    }
  }
  return n % 2 === 1;
}

test("контур: эллипс не вырождается, звезда сверху, линия — прямоугольник", () => {
  const ell = nodeShapePath(defaultNode("ellipse", { id: "e", w: 40, h: 20 }));
  const eb = pathBounds(parsePath(ell));
  assert.ok(eb);
  near(eb!.w, 40, 0.05);
  near(eb!.h, 20, 0.05);
  assert.equal(inside(ell, 20, 10), true);
  assert.equal(inside(ell, 1, 1), false);
  assert.equal(parsePath(ell).some((s) => s.t === "C"), true);

  const star = polygonVertices({ type: "star", w: 10, h: 20, starPoints: 5, innerRadius: 0.382 });
  assert.equal(star.length, 10);
  near(star[0].x, 5);
  near(star[0].y, 0);

  const tri = polygonVertices({ type: "polygon", w: 30, h: 30, sides: 3 });
  near(tri[0].x, 15);
  near(tri[0].y, 0);

  const line = nodeShapePath(defaultNode("line", { id: "l", w: 8, h: 4, points: [{ x: 0, y: 0 }, { x: 8, y: 4 }] }));
  const lb = pathBounds(parsePath(line));
  assert.ok(lb);
  near(lb!.w, 8, 0.01);
  near(lb!.h, 4, 0.01);
  assert.equal(parsePath(line).some((s) => s.t === "Z"), true);
});

test("tracePath не вызывает clip", () => {
  const calls: string[] = [];
  let clip = 0;
  const ctx: TraceCtx & { clip?: () => void } = {
    beginPath() {
      calls.push("begin");
    },
    moveTo(x, y) {
      calls.push(`M${x},${y}`);
    },
    lineTo(x, y) {
      calls.push(`L${x},${y}`);
    },
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
      calls.push(`C${c1x},${c1y},${c2x},${c2y},${x},${y}`);
    },
    quadraticCurveTo(cx, cy, x, y) {
      calls.push(`Q${cx},${cy},${x},${y}`);
    },
    closePath() {
      calls.push("Z");
    },
    clip() {
      clip++;
    },
  };
  tracePath(ctx, "M1 2 L3 4 C5 6 7 8 9 10 Q11 12 13 14 Z");
  assert.equal(clip, 0);
  assert.deepEqual(calls, ["begin", "M1,2", "L3,4", "C5,6,7,8,9,10", "Q11,12,13,14", "Z"]);
});

test("контур маски: сдвиг ребёнка и отражение flipY", () => {
  const page = defaultNode("page", { id: "p", index: "a0" });
  const mask = defaultNode("mask", { id: "m", parentId: "p", index: "a0", x: 0, y: 0, w: 100, h: 100 });
  const rect = defaultNode("rect", { id: "c", parentId: "m", index: "a0", x: 10, y: 10, w: 20, h: 20, rotation: 0 });
  const b = pathBounds(parsePath(maskOutline(ixOf([page, mask, rect]), "m")));
  assert.ok(b);
  near(b!.x, 10);
  near(b!.y, 10);
  near(b!.w, 20);
  near(b!.h, 20);

  const vector = defaultNode("vector", {
    id: "v",
    parentId: "m",
    index: "a0",
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    rotation: 0,
    path: "M0 0 L10 0 L10 4 Z",
    flipY: true,
  });
  const flipped = pathBounds(parsePath(maskOutline(ixOf([page, mask, vector]), "m")));
  assert.ok(flipped);
  near(flipped!.y, 6);
  near(flipped!.h, 4);
});

test("маска: нижний первый, обратный порядок id, абсолютная позиция сохраняется", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const bottom = defaultNode("rect", { id: "bottom", parentId: pageId, index: "a0", x: 0, y: 0, w: 10, h: 10 });
  const top = defaultNode("rect", {
    id: "top",
    parentId: pageId,
    index: "a1",
    x: 30,
    y: 5,
    w: 20,
    h: 8,
    rotation: 15,
  });
  insertNodes(doc, [bottom, top]);
  const before = world(read(doc), "top");
  const id = applyMask(doc, ["top", "bottom"]);
  assert.ok(id);
  const ix = read(doc);
  const mask = ix.byId[id!];
  assert.equal(mask.type, "mask");
  assert.equal(mask.name, "Маска");
  const kids = childrenOf(ix, id!);
  assert.deepEqual(kids.map((k) => k.id), ["bottom", "top"]);
  const after = world(ix, "top");
  near(after.x, before.x);
  near(after.y, before.y);
  assert.equal(ix.byId.bottom.parentId, id);
});

test("чужой родитель, один объект, страница и замок — отказ", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const frame = defaultNode("frame", { id: "f", parentId: pageId, index: "a0", x: 0, y: 0, w: 80, h: 80 });
  const inside = defaultNode("rect", { id: "in", parentId: "f", index: "a0", x: 1, y: 1, w: 10, h: 10 });
  const outside = defaultNode("rect", { id: "out", parentId: pageId, index: "a1", x: 2, y: 2, w: 10, h: 10 });
  const locked = defaultNode("rect", { id: "k", parentId: pageId, index: "a2", x: 3, y: 3, w: 10, h: 10, locked: true });
  const free = defaultNode("ellipse", { id: "e", parentId: pageId, index: "a3", x: 4, y: 4, w: 10, h: 10 });
  insertNodes(doc, [frame, inside, outside, locked, free]);
  const before = docToSnapshot(doc).nodes;
  assert.equal(applyMask(doc, ["in", "out"]), null);
  assert.equal(applyMask(doc, ["out"]), null);
  assert.equal(applyMask(doc, [pageId, "out"]), null);
  assert.equal(applyMask(doc, ["k", "e"]), null);
  const after = docToSnapshot(doc).nodes;
  assert.equal(Object.keys(after).length, Object.keys(before).length);
  assert.equal(after.in.parentId, "f");
  assert.equal(after.out.parentId, pageId);
  assert.equal(Object.values(after).some((n) => n.type === "mask"), false);
});

test("снятие маски возвращает детей и сохраняет позицию; один undo на сбор и на снятие", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  insertNodes(doc, [
    defaultNode("rect", { id: "a", parentId: pageId, index: "a0", x: 0, y: 0, w: 10, h: 12 }),
    defaultNode("ellipse", { id: "b", parentId: pageId, index: "a1", x: 40, y: 6, w: 16, h: 16, rotation: 20 }),
  ]);
  um.stopCapturing();
  const before = world(read(doc), "b");
  const id = applyMask(doc, ["a", "b"]);
  assert.ok(id);
  um.stopCapturing();
  const kids = releaseMasks(doc, [id!]);
  assert.deepEqual(kids, ["a", "b"]);
  let ix = read(doc);
  assert.equal(ix.byId[id!], undefined);
  assert.equal(ix.byId.a.parentId, pageId);
  assert.equal(ix.byId.b.parentId, pageId);
  const after = world(ix, "b");
  near(after.x, before.x);
  near(after.y, before.y);

  um.undo();
  ix = read(doc);
  assert.equal(ix.byId[id!].type, "mask");
  assert.deepEqual(childrenOf(ix, id!).map((k) => k.id), ["a", "b"]);

  um.undo();
  ix = read(doc);
  assert.equal(ix.byId[id!], undefined);
  assert.equal(ix.byId.a.parentId, pageId);
  assert.equal(ix.byId.a.type, "rect");
  assert.equal(Object.values(ix.byId).some((n) => n.type === "group" || n.type === "mask"), false);
});

test("toggleMask собирает и снимает", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  insertNodes(doc, [
    defaultNode("rect", { id: "a", parentId: pageId, index: "a0", x: 0, y: 0, w: 10, h: 10 }),
    defaultNode("rect", { id: "b", parentId: pageId, index: "a1", x: 20, y: 0, w: 10, h: 10 }),
  ]);
  const made = toggleMask(doc, ["b", "a"]);
  assert.equal(typeof made, "string");
  const back = toggleMask(doc, [made as string]);
  assert.deepEqual(back, ["a", "b"]);
  const ix = read(doc);
  assert.equal(ix.byId.a.parentId, pageId);
  assert.equal(Object.values(ix.byId).some((n) => n.type === "mask"), false);
});
