import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { buildIndex, defaultNode, docToSnapshot, initDesignDoc, insertNodes, newUndoManager, type NodeData } from "@/lib/canvas-ydoc";
import { pasteHere, pasteReplace } from "./clipboard-edit";

function node(doc: Y.Doc, id: string) {
  return buildIndex(docToSnapshot(doc).nodes).byId[id];
}

function clipOf(n: NodeData, abs: { x: number; y: number; rotation: number }) {
  return JSON.stringify({ vdDesign: 1, roots: [n.id], absRoots: { [n.id]: abs }, nodes: { [n.id]: n } });
}

test("вставить сюда кладёт центр рамки в точку", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const um = newUndoManager(doc);
  const src = defaultNode("rect", { id: "a", parentId: "old", index: "a0", x: 0, y: 0, w: 20, h: 10, name: "Куб" });
  const ids = pasteHere(doc, clipOf(src, { x: 0, y: 0, rotation: 0 }), { x: 100, y: 50 }, pageId);
  assert.ok(ids && ids.length === 1);
  const n = node(doc, ids![0]);
  assert.equal(n.parentId, pageId);
  assert.equal(n.name, "Куб");
  assert.ok(Math.abs(n.x - 90) < 0.01, String(n.x));
  assert.ok(Math.abs(n.y - 45) < 0.01, String(n.y));
  um.undo();
  assert.equal(node(doc, ids![0]), undefined);
});

test("вставить с заменой сохраняет рамку цели и убирает её", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const target = defaultNode("rect", {
    id: "t",
    parentId: pageId,
    index: "a0",
    x: 100,
    y: 200,
    w: 40,
    h: 30,
    name: "Цель",
    fills: [{ type: "solid", color: "#111111" }],
  });
  insertNodes(doc, [target]);
  const src = defaultNode("ellipse", {
    id: "s",
    parentId: "old",
    index: "a0",
    x: 0,
    y: 0,
    w: 8,
    h: 8,
    name: "Источник",
    fills: [{ type: "solid", color: "#00ff00" }],
  });
  const ids = pasteReplace(doc, ["t"], clipOf(src, { x: 0, y: 0, rotation: 0 }));
  assert.ok(ids);
  assert.equal(node(doc, "t"), undefined);
  const n = node(doc, ids![0]);
  assert.equal(n.type, "ellipse");
  assert.equal(n.name, "Источник");
  assert.equal(n.x, 100);
  assert.equal(n.y, 200);
  assert.equal(n.w, 40);
  assert.equal(n.h, 30);
  assert.equal(n.index, "a0");
  assert.equal(n.fills[0] && n.fills[0].type === "solid" ? n.fills[0].color : "", "#00ff00");
});

test("пустой и чужой буфер не вставляются", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  assert.equal(pasteHere(doc, "{}", { x: 0, y: 0 }, pageId), null);
  assert.equal(pasteReplace(doc, ["нет"], "{}"), null);
});
