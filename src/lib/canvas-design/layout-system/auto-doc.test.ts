import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { buildIndex, defaultNode, docToSnapshot, initDesignDoc, insertNodes, LOCAL_ORIGIN, newUndoManager, updateNodes } from "../../canvas-ydoc";
import { defaultAutoLayout, readLayout } from "./layout";
import { reflowAutoLayout } from "./reflow";
import { toggleAutoLayout } from "./auto-doc";

test("Shift+A на фрейме включает и выключает layout, дети встают в ряд, undo один шаг", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const f = defaultNode("frame", { id: "f", parentId: pageId, index: "a0", x: 0, y: 0, w: 300, h: 200 });
  const a = defaultNode("rect", { id: "a", parentId: "f", index: "a0", x: 40, y: 10, w: 20, h: 10 });
  const b = defaultNode("rect", { id: "b", parentId: "f", index: "a1", x: 10, y: 10, w: 15, h: 10 });
  insertNodes(doc, [f, a, b]);
  const um = newUndoManager(doc);
  const on = toggleAutoLayout(doc, ["f"]);
  assert.deepEqual(on, { selected: ["f"] });
  const ix = buildIndex(docToSnapshot(doc).nodes);
  assert.equal(readLayout(ix.byId.f.layout)?.mode, "horizontal");
  // b левее по центру оси, после перестановки он первый в ряду.
  assert.ok(ix.byId.b.x < ix.byId.a.x);
  assert.equal(um.undoStack.length, 1);
  um.stopCapturing();
  toggleAutoLayout(doc, ["f"]);
  assert.equal(readLayout(docToSnapshot(doc).nodes.f.layout), null);
  um.undo();
  assert.equal(readLayout(docToSnapshot(doc).nodes.f.layout)?.mode, "horizontal");
});

test("несколько объектов собираются в новую рамку с авто-раскладкой", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const a = defaultNode("rect", { id: "a", parentId: pageId, index: "a0", x: 0, y: 0, w: 20, h: 10 });
  const b = defaultNode("rect", { id: "b", parentId: pageId, index: "a1", x: 50, y: 0, w: 20, h: 12 });
  insertNodes(doc, [a, b]);
  const res = toggleAutoLayout(doc, ["a", "b"]);
  assert.ok("selected" in res);
  if (!("selected" in res)) return;
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const fr = ix.byId[res.selected[0]];
  assert.equal(fr.type, "frame");
  assert.equal(ix.byId.a.parentId, fr.id);
  assert.equal(ix.byId.b.parentId, fr.id);
  assert.equal(readLayout(fr.layout)?.sizing.h, "hug");
  assert.ok(ix.byId.a.x < ix.byId.b.x);
});

test("сдвиг ребёнка и пересчёт сливаются в один шаг undo", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const f = defaultNode("frame", {
    id: "f",
    parentId: pageId,
    index: "a0",
    x: 0,
    y: 0,
    w: 200,
    h: 40,
    layout: { ...defaultAutoLayout(), gap: 0, padding: [0, 0, 0, 0], sizing: { h: "fixed", v: "fixed" } },
  });
  const a = defaultNode("rect", { id: "a", parentId: "f", index: "a0", x: 0, y: 0, w: 10, h: 10 });
  const b = defaultNode("rect", { id: "b", parentId: "f", index: "a1", x: 10, y: 0, w: 10, h: 10 });
  insertNodes(doc, [f, a, b]);
  const um = newUndoManager(doc);
  doc.transact(() => updateNodes(doc, { a: { x: 40 } }, LOCAL_ORIGIN), LOCAL_ORIGIN);
  const patches = reflowAutoLayout(docToSnapshot(doc).nodes);
  assert.ok(Object.keys(patches).length > 0);
  doc.transact(() => updateNodes(doc, patches, LOCAL_ORIGIN), LOCAL_ORIGIN);
  const ix = buildIndex(docToSnapshot(doc).nodes);
  assert.ok(ix.byId.b.x < ix.byId.a.x);
  assert.equal(um.undoStack.length, 1);
  um.undo();
  const back = docToSnapshot(doc).nodes;
  assert.equal(back.a.x, 0);
  assert.equal(back.a.index, "a0");
  assert.equal(back.b.x, 10);
});

test("разные родители не заворачиваются", () => {
  const doc = new Y.Doc();
  const pageId = initDesignDoc(doc);
  const f = defaultNode("frame", { id: "f", parentId: pageId, index: "a0", w: 100, h: 100 });
  const a = defaultNode("rect", { id: "a", parentId: pageId, index: "a1", w: 10, h: 10 });
  const b = defaultNode("rect", { id: "b", parentId: "f", index: "a0", w: 10, h: 10 });
  insertNodes(doc, [f, a, b]);
  const res = toggleAutoLayout(doc, ["a", "b"]);
  assert.ok("error" in res);
});
