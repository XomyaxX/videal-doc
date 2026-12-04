import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  defaultNode,
  docToSnapshot,
  indicesBetween,
  initDesignDoc,
  insertNodes,
  lastChildIndex,
  newUndoManager,
  updateNodes,
  type NodeData,
  type NodeType,
} from "../../canvas-ydoc";
import { appendIndexes, commitInsert, commitLocal, freshIndex } from "./api";
import { FOLLOW_ORIGIN, autoflowPairs, connectorNode, followPatches, linkGeometry } from "./autoflow";

function node(id: string, type: NodeType, parentId: string | null, index: string, extra: Partial<NodeData> = {}): NodeData {
  return defaultNode(type, { id, parentId, index, ...extra });
}

function ixOf(nodes: NodeData[]) {
  return buildIndex(Object.fromEntries(nodes.map((n) => [n.id, n])));
}

test("порядок выделения и якоря сторон", () => {
  const page = node("page", "page", null, "a0");
  const other = node("page2", "page", null, "a1");
  const a = node("a", "rect", "page", "a0", { x: 0, y: 0, w: 100, h: 40 });
  const b = node("b", "rect", "page", "a1", { x: 200, y: 0, w: 100, h: 40 });
  const c = node("c", "rect", "page", "a2", { x: 0, y: 120, w: 40, h: 40 });
  const foreign = node("f", "rect", "page2", "a0", { x: 0, y: 0, w: 10, h: 10 });
  const link = node("k", "connector", "page", "a3");
  const ix = ixOf([page, other, a, b, c, foreign, link]);

  assert.deepEqual(autoflowPairs(ix, ["c", "a", "a", "b", "k", "f"], "page"), [
    ["c", "a"],
    ["a", "b"],
  ]);

  const straight = linkGeometry(ix, "a", "b", "straight");
  assert.ok(straight);
  assert.deepEqual(straight!.points, [
    { x: 100, y: 20 },
    { x: 200, y: 20 },
  ]);
  assert.equal(straight!.box.x, 92);
  assert.equal(straight!.box.y, 12);

  const elbow = linkGeometry(ix, "a", "c", "elbow");
  assert.ok(elbow);
  assert.equal(elbow!.points.length, 3);
  assert.deepEqual(elbow!.points[0], { x: 50, y: 40 });
  assert.deepEqual(elbow!.points[2], { x: 20, y: 120 });
  assert.equal(elbow!.points[1].x, 50);
  assert.equal(elbow!.points[1].y, 120);

  const curve = linkGeometry(ix, "a", "b", "curve");
  assert.equal(curve?.points.length, 4);
  assert.ok((curve?.points[1].x ?? 0) > 100);
});

test("вставка связей — один undo, подтяжка рамки в undo не попадает", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const a = defaultNode("rect", { parentId: pageId, x: 0, y: 0, w: 100, h: 40 });
  const b = defaultNode("rect", { parentId: pageId, x: 200, y: 0, w: 100, h: 40 });
  commitLocal(doc, () => {
    const idx = indicesBetween(lastChildIndex(freshIndex(doc), pageId), null, 2);
    a.index = idx[0];
    b.index = idx[1];
    insertNodes(doc, [a, b], LOCAL_ORIGIN);
  });
  um.stopCapturing();
  const indexes = appendIndexes(doc, pageId, 1);
  const link = connectorNode(freshIndex(doc), a.id, b.id, pageId, indexes[0], "straight");
  assert.ok(link);
  commitInsert(doc, [link!], () => um.stopCapturing());
  assert.equal(docToSnapshot(doc).nodes[link!.id].points?.length ?? 0, 0);
  assert.equal((docToSnapshot(doc).nodes[link!.id].endHead as string) ?? "", "arrow");

  updateNodes(doc, { [b.id]: { x: 300 } }, LOCAL_ORIGIN);
  um.stopCapturing();
  const before = um.undoStack.length;
  const patches = followPatches(freshIndex(doc));
  assert.equal(Object.keys(patches).length, 1);
  assert.equal((patches[link!.id].from as { point: { x: number } }).point.x, 100);
  assert.equal((patches[link!.id].to as { point: { x: number } }).point.x, 300);
  updateNodes(doc, patches, FOLLOW_ORIGIN);
  assert.equal(um.undoStack.length, before);
  assert.deepEqual(followPatches(freshIndex(doc)), {});

  um.undo();
  assert.equal(docToSnapshot(doc).nodes[b.id].x, 200);
  const again = followPatches(freshIndex(doc));
  updateNodes(doc, again, FOLLOW_ORIGIN);
  assert.equal((docToSnapshot(doc).nodes[link!.id].to as { point: { x: number } }).point.x, 200);
  assert.equal(um.undoStack.length, before - 1);

  um.undo();
  assert.equal(docToSnapshot(doc).nodes[link!.id], undefined);
});
